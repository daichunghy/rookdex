// @vitest-environment node
import { readFileSync } from "node:fs"
import { JSDOM } from "jsdom"
import { afterEach, describe, expect, it, vi } from "vitest"
import raw from "../data/cheats.json"
import { translator } from "../i18n"
import { cheatFileSchema } from "../model/cheats"
import Cheats from "../pages/[locale]/cheats.astro"
import { wireDexSearch } from "../scripts/dex-search"
import { axeViolations } from "./axe"
import { renderDoc } from "./render"

vi.mock("astro:content", async () => {
	const { cheatFileSchema: schema } = await import("../model/cheats")
	const data = schema.parse((await import("../data/cheats.json")).default)
	// The groups arrive reversed, as the real content layer returns them in id order, so the page
	// has to sort them itself.
	return {
		getCollection: async (name: string) =>
			(name === "cheatGroups" ? [...data.groups].reverse() : data.cheats).map((entry) => ({
				id: entry.id,
				data: entry,
			})),
	}
})

afterEach(() => {
	vi.unstubAllGlobals()
})

const data = cheatFileSchema.parse(raw)
const page = (locale: "en" | "nb") => renderDoc(Cheats, { params: { locale } })
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim()

/** The page in a live DOM with the search wired, as the browser runs it. */
async function live(locale: "en" | "nb") {
	const html = `<!doctype html>${(await page(locale)).documentElement.outerHTML}`
	const { window } = new JSDOM(html)
	const root = window.document.querySelector<HTMLElement>("[data-dex-search]")
	if (!root) throw new Error("no search root")
	vi.stubGlobal("document", window.document)
	wireDexSearch(root, { innerHeight: 800, addEventListener: () => {} })
	const input = root.querySelector<HTMLInputElement>("[data-dex-input]") as HTMLInputElement
	const query = (value: string) => {
		input.value = value
		input.dispatchEvent(new window.Event("input"))
	}
	const shown = () =>
		[...root.querySelectorAll<HTMLElement>("[data-dex-results] > li")].filter((li) => !li.hidden)
	return { root, query, shown, window }
}

describe("Cheats page (guides-nav spec §4.1)", () => {
	it("lights Menu and marks the Cheats row", async () => {
		const doc = await page("en")
		expect(doc.querySelector("[data-menu-button]")?.classList.contains("lit")).toBe(true)
		expect(text(doc.querySelector('[data-menu-panel] [aria-current="page"]'))).toBe("Cheats")
	})

	it("puts each cheat's name in an h3 under its group's h2", async () => {
		const doc = await page("en")
		const sections = [...doc.querySelectorAll("section.cheat-group")]
		expect(sections).toHaveLength(5)
		expect(sections.reduce((n, s) => n + s.querySelectorAll("h3").length, 0)).toBe(61)
		for (const section of sections) expect(section.querySelector("h2")).not.toBeNull()
	})

	it("renders each group's shared sources once, under its h2", async () => {
		const doc = await page("en")
		const first = doc.querySelector("section.cheat-group")
		expect(first?.querySelectorAll(".group-sources a")).toHaveLength(data.groups[0].sources.length)
	})

	it("counts each group's cheats in its h2", async () => {
		const doc = await page("en")
		const counts = [...doc.querySelectorAll("section.cheat-group h2 .count")].map((c) => text(c))
		expect(counts).toEqual(["10", "11", "21", "3", "16"])
	})

	it.each(["en", "nb"] as const)("gives cheat headings a spoken count in %s", async (locale) => {
		const doc = await page(locale)
		const headings = [...doc.querySelectorAll("section.cheat-group h2")]
		expect(headings).toHaveLength(5)
		for (const heading of headings) {
			const badge = heading.querySelector(".count")
			const count = text(badge)
			expect(badge?.getAttribute("aria-hidden")).toBe("true")
			const spoken = heading.querySelector(".visually-hidden")
			expect(spoken?.previousSibling?.textContent).toMatch(/\S$/)
			expect(spoken?.nextElementSibling).toBe(badge)
			expect(text(spoken)).toBe(
				`, ${translator(locale).plural("cheats.groupCount", Number(count))}`
			)
		}
	})

	it("does not repeat a group's sources on its cards", async () => {
		const doc = await page("en")
		for (const section of doc.querySelectorAll("section.cheat-group")) {
			const listed = new Set(
				[...section.querySelectorAll(".group-sources a")].map((a) => a.getAttribute("href"))
			)
			expect(listed.size).toBeGreaterThan(0)
			for (const a of section.querySelectorAll(".cheat-cards a")) {
				expect(listed.has(a.getAttribute("href"))).toBe(false)
			}
		}
	})

	// The search hides the groups and their source lists, so a result card has to carry every
	// outlet itself or a searched cheat shows none.
	it("lists every source of its cheat on a search-result card", async () => {
		const doc = await page("en")
		const cards = [...doc.querySelectorAll("[data-dex-results] > li .cheat")]
		expect(cards).toHaveLength(data.cheats.length)
		for (const card of cards) {
			const cheat = data.cheats.find((c) => c.name === text(card.querySelector(".cheat-name")))
			if (!cheat) throw new Error(`no cheat named ${text(card.querySelector(".cheat-name"))}`)
			const own = new Set(
				[...(cheat.input?.sources ?? []), ...(cheat.unlock?.sources ?? [])].map((s) => s.url)
			)
			const listed = new Set([...card.querySelectorAll("a")].map((a) => a.getAttribute("href")))
			expect(listed, cheat.id).toEqual(own)
		}
	})

	it("names the cheats in English on nb", async () => {
		const doc = await page("nb")
		for (const h3 of doc.querySelectorAll("section.cheat-group h3")) {
			expect(h3.getAttribute("lang")).toBe("en")
		}
	})

	it("gives every group a jump chip with its count", async () => {
		const doc = await page("en")
		const chips = [...doc.querySelectorAll(".chip-list a")]
		expect(chips.map((a) => a.getAttribute("href"))).toEqual(
			data.groups.map((g) => `#group-${g.id}`)
		)
		expect(chips.map((a) => text(a.querySelector(".count")))).toEqual(["10", "11", "21", "3", "16"])
	})

	it("ships the search field hidden, for the script to show", async () => {
		const doc = await page("en")
		expect(doc.querySelector("[data-cheat-search]")?.hasAttribute("hidden")).toBe(true)
	})

	// With every input, unlock and source list filled in, axe over all 122 cards (the groups plus
	// the hidden result list) went from under 0.5 s to about 10 s, past the 15 s cap in a full
	// parallel run. Each list keeps its first two cards, plus Videotape, whose input carries the
	// Not confirmed yet tag, so every kind of card line is still checked along with the page's
	// landmarks, headings and chip row.
	const trimCards = (doc: Document) => {
		for (const list of doc.querySelectorAll(".cheat-cards")) {
			for (const [index, card] of [...list.children].entries()) {
				if (index >= 2 && !card.querySelector("#cheat-videotape")) card.remove()
			}
		}
		return doc
	}

	it.each(["en", "nb"] as const)("has no axe violations in %s", async (locale) => {
		const doc = trimCards(await page(locale))
		expect(doc.querySelector("#cheat-videotape .tag")).not.toBeNull()
		expect(await axeViolations(`<!doctype html>${doc.documentElement.outerHTML}`)).toEqual([])
	})

	it.each(["en", "nb"] as const)(
		"has no axe violations with the Menu panel open in %s",
		async (locale) => {
			const doc = trimCards(await page(locale))
			doc.querySelector("[data-menu-panel]")?.removeAttribute("popover")
			expect(await axeViolations(`<!doctype html>${doc.documentElement.outerHTML}`)).toEqual([])
		}
	)
})

describe("Cheats search (spec §4.1)", () => {
	it("finds all 16 screen filters with 'filter'", async () => {
		const { query, shown } = await live("en")
		query("filter")
		expect(shown()).toHaveLength(16)
	})

	// The name goes in as a row value: vitest reads a literal `$250` in the title as a token.
	it.each(["penger", "250000", "250 000", "money"].map((word) => ["$250,000", word]))(
		"finds %s with %j",
		async (name, word) => {
			const { query, shown } = await live("nb")
			query(word)
			expect(shown().map((li) => text(li.querySelector(".cheat-name")))).toContain(name)
		}
	)

	it("hides the groups and the chips while a query is active", async () => {
		const { root, query } = await live("en")
		const tiles = root.querySelector<HTMLElement>("[data-dex-tiles]")
		query("filter")
		expect(tiles?.hidden).toBe(true)
		query("")
		expect(tiles?.hidden).toBe(false)
	})

	it("shows a query with markup or $& as text (Review Focus 4)", async () => {
		const { root, query } = await live("en")
		query("<b>$&")
		const empty = root.querySelector("[data-dex-empty-text]")
		expect(empty?.textContent).toContain("<b>$&")
		expect(empty?.querySelector("b")).toBeNull()
	})
})

describe("Cheats page search results spacing", () => {
	it("keeps the .dex-results bottom margin the scoped .cheat-cards margin would drop", () => {
		const css = readFileSync(new URL("../pages/[locale]/cheats.astro", import.meta.url), "utf8")
		expect(css).toMatch(/\.cheat-cards\.dex-results \{\s*margin: 0 0 var\(--space-4\);/)
	})
})
