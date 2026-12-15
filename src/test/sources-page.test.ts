import { describe, expect, it, vi } from "vitest"
import { categoryIds, seedItems } from "../model/seed"
import { isGameSource } from "../model/tiers"
import Sources from "../pages/[locale]/tracker/sources.astro"
import { spoilersPrepaintScript } from "../scripts/spoilers-prepaint"
import { renderDoc } from "./render"

const live = seedItems.filter((item) => !item.retired)
// The page holds an entry per live item, so a render takes 1 to 3 s alone and hit 18 s once under
// full-suite load (15.12). The tests only read the page, so each locale renders once and is shared.
// A test that changes the DOM must call renderDoc itself. A failed render is dropped, not reused.
const rendered = new Map<"en" | "nb", Promise<Document>>()
const page = (locale: "en" | "nb") => {
	const hit = rendered.get(locale)
	if (hit) return hit
	const doc = renderDoc(Sources, { params: { locale } }).catch((error: unknown) => {
		rendered.delete(locale)
		throw error
	})
	rendered.set(locale, doc)
	return doc
}
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim()

// A test still pays for one render (the spoiler test also re-imports the page), past the 15 s
// default under load. 60 s keeps that slack and still fails a real hang.
const fullPage = { timeout: 60_000 }

describe("Sources page (feedback spec §5)", fullPage, () => {
	it("fills the screen from 2560 px like the tracker (tracker refresh spec §14.2)", async () => {
		const main = (await page("en")).querySelector("main")
		expect(main?.classList.contains("cards-wide")).toBe(true)
		expect(main?.classList.contains("fill-screen")).toBe(true)
	})

	it("is a titled page under the Tracker tab", async () => {
		const doc = await page("en")
		expect(doc.querySelector("h1")?.textContent).toBe("Sources")
		expect(doc.querySelector(".lede")?.textContent).toBe(
			"Where every item in the tracker comes from."
		)
		expect(doc.title).toBe("Sources for every item in the GTA 6 tracker · Rookdex")
		// The lede is too short for a search result, so the description has its own key.
		expect(doc.querySelector('meta[name="description"]')?.getAttribute("content")).toMatch(
			/^Where every item in the GTA 6 tracker comes from. /
		)
		const lit = doc.querySelector('nav[aria-label="Main"] [aria-current]')
		expect(text(lit)).toBe("Tracker")
		expect(lit?.getAttribute("aria-current")).toBe("true")
	})

	it("has one entry per live item, anchored on its seed id", async () => {
		const doc = await page("en")
		const ids = [...doc.querySelectorAll("article.source-entry")].map((a) => a.id)
		expect([...ids].sort()).toEqual(live.map((item) => item.id).sort())
		for (const item of seedItems.filter((i) => i.retired)) {
			expect(doc.getElementById(item.id)).toBeNull()
		}
	})

	it("links every source out in a new tab, with its outlet under it", async () => {
		const doc = await page("nb")
		for (const item of live) {
			const entry = doc.getElementById(item.id)
			expect(text(entry?.querySelector("h3"))).toBe(item.name)
			const links = [...(entry?.querySelectorAll('a[target="_blank"]') ?? [])]
			expect(links.map((a) => a.getAttribute("href"))).toEqual(
				item.sources.flatMap((s) => (isGameSource(s) ? [] : [s.url]))
			)
			for (const a of links) expect(a.querySelector(".new-tab-note")).not.toBeNull()
			expect(entry?.querySelectorAll(".outlet")).toHaveLength(item.sources.length)
		}
	})

	it("counts the live items of each category on its chip, in the tracker's order", async () => {
		const doc = await page("en")
		const chips = [...doc.querySelectorAll(".chip-list a")]
		const categories = categoryIds(live)
		expect(chips.map((a) => a.getAttribute("href"))).toEqual(categories.map((c) => `#cat-${c}`))
		expect(chips.map((a) => a.querySelector(".count")?.textContent)).toEqual(
			categories.map((c) => String(live.filter((item) => item.category === c).length))
		)
		for (const c of categories) expect(doc.getElementById(`cat-${c}`)?.tagName).toBe("H2")
	})

	it("links each category heading to its Dex page", async () => {
		const doc = await page("nb")
		for (const c of categoryIds(live)) {
			const link = doc.getElementById(`cat-${c}`)?.querySelector("a")
			expect(link?.getAttribute("href")).toBe(`/nb/dex/${c}/`)
		}
	})

	it("marks the English seed text on nb, and only that", async () => {
		const doc = await page("nb")
		for (const item of live.slice(0, 5)) {
			const entry = doc.getElementById(item.id)
			expect(entry?.querySelector("h3")?.getAttribute("lang")).toBe("en")
			const titles = [...(entry?.querySelectorAll(".source-list a > span[lang='en']") ?? [])]
			expect(titles.map((s) => s.textContent)).toEqual(
				item.sources.flatMap((s) => (isGameSource(s) ? [] : [s.title]))
			)
		}
		for (const note of doc.querySelectorAll(".new-tab-note")) {
			expect(note.closest("[lang='en']")).toBeNull()
		}
		const en = await page("en")
		expect(en.querySelector(".source-section [lang='en']")).toBeNull()
	})

	it("links back to each item's checkbox, named with the item", async () => {
		const doc = await page("en")
		for (const item of live) {
			const back = doc.getElementById(item.id)?.querySelector("a.back")
			expect(back?.getAttribute("href")).toBe(`/en/tracker/#item-${item.id}`)
			expect(text(back)).toBe(`Back to the item in the tracker: ${item.name}`)
		}
	})

	it("ships the nine story contacts hidden, with one line at the end of Contacts", async () => {
		const doc = await page("en")
		const spoilers = live.filter((item) => item.category === "contacts" && item.spoiler)
		expect(spoilers.map((item) => item.id).sort()).toEqual(
			Array.from({ length: 9 }, (_, n) => `contacts/story-contact-${n + 1}`)
		)
		for (const item of spoilers) {
			const entry = doc.getElementById(item.id)
			expect(
				entry?.matches("div.spoiler-wrap[data-nosnippet][hidden] > article.source-entry")
			).toBe(true)
			expect(entry?.parentElement?.getAttribute("data-spoiler-list")).toBe("contacts/contacts")
		}
		const section = doc.getElementById("cat-contacts")?.closest("section")
		expect(section?.querySelectorAll(".spoiler-wrap")).toHaveLength(spoilers.length)
		const lines = [...(section?.querySelectorAll("[data-spoiler-line]") ?? [])]
		expect(lines.map((line) => text(line.querySelector(":scope > span")))).toEqual([
			"9 more hidden in Contacts",
		])
		expect(section?.lastElementChild).toBe(lines[0])
		// No contact's name in the line (spec §5).
		for (const item of spoilers) expect(lines[0]?.textContent).not.toContain(item.name)
		// Counts never hide (spec §4): the Contacts chip counts all ten.
		expect(text(doc.querySelector('.chip-list a[href="#cat-contacts"] .count'))).toBe("10")
		expect(doc.body.innerHTML).toContain(spoilersPrepaintScript())
		expect(doc.querySelector('script[type="module"][src*="tracker/sources.astro"]')).not.toBeNull()
		const nb = await page("nb")
		const nbLine = nb.querySelector('[data-spoiler-line="contacts/contacts"]')
		expect(text(nbLine?.querySelector(":scope > span"))).toBe("9 til er skjult i Kontakter")
	})
})

describe("Sources page spoiler entries (spoiler switch spec §5)", fullPage, () => {
	// The animals seed has no story spoilers, so this test marks one bird as a spoiler.
	const birds = live.filter((item) => item.category === "animals" && item.group === "birds")

	it("wraps a spoiler entry, counts it in a line at the section's end and keeps the chip count", async () => {
		const secretId = birds[0].id
		vi.resetModules()
		vi.doMock("../model/seed", async (actual) => {
			const real = await actual<typeof import("../model/seed")>()
			return {
				...real,
				seedItems: seedItems.map((item) =>
					item.id === secretId ? { ...item, spoiler: "story" as const } : item
				),
			}
		})
		try {
			const { default: Mocked } = await import("../pages/[locale]/tracker/sources.astro")
			const doc = await renderDoc(Mocked, { params: { locale: "en" } })
			const entry = doc.getElementById(secretId)
			expect(
				entry?.matches("div.spoiler-wrap[data-nosnippet][hidden] > article.source-entry")
			).toBe(true)
			expect(entry?.parentElement?.getAttribute("data-spoiler-list")).toBe("animals/birds")
			expect(doc.querySelectorAll('.spoiler-wrap[data-spoiler-list^="animals/"]')).toHaveLength(1)
			const section = doc.getElementById("cat-animals")?.closest("section")
			const lines = [...(section?.querySelectorAll("[data-spoiler-line]") ?? [])]
			expect(lines.map((line) => text(line.querySelector(":scope > span")))).toEqual([
				"1 more hidden in Birds",
			])
			expect(lines[0]?.getAttribute("data-spoiler-line")).toBe("animals/birds")
			expect(section?.lastElementChild).toBe(lines[0])
			// No item name in a line about a hidden item (spec §5).
			expect(lines[0]?.textContent).not.toContain(birds[0].name)
			const button = lines[0]?.querySelector("button[data-spoiler-show]")
			expect(button?.hasAttribute("hidden")).toBe(true)
			expect(button?.getAttribute("aria-controls")).toBe(secretId)
			expect(text(button?.querySelector(".visually-hidden"))).toBe(
				"Show 1 hidden in Animals · Birds"
			)
			// Counts never hide (spec §4): the Animals chip still counts the hidden entry.
			const chip = doc.querySelector('.chip-list a[href="#cat-animals"] .count')
			expect(chip?.textContent).toBe(
				String(live.filter((item) => item.category === "animals").length)
			)
			expect(doc.querySelector('[role="status"][data-spoiler-status]')).not.toBeNull()
			expect(doc.querySelector("[data-spoiler-link]")?.hasAttribute("hidden")).toBe(true)
			expect(doc.body.innerHTML).toContain(spoilersPrepaintScript())
			expect(
				doc.querySelector('script[type="module"][src*="tracker/sources.astro"]')
			).not.toBeNull()
		} finally {
			vi.doUnmock("../model/seed")
			vi.resetModules()
		}
	})
})
