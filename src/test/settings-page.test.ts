import { readdirSync, readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import pkg from "../../package.json"
import { retiredKey } from "../model/seedDelivery"
import Settings from "../pages/[locale]/settings.astro"
import { settingsPrepaintScript } from "../scripts/settings-prepaint"
import { spoilerSettingPrepaintScript } from "../scripts/spoiler-setting-prepaint"
import { axeViolations } from "./axe"
import { renderDoc } from "./render"

const settings = (locale: "en" | "nb") => renderDoc(Settings, { params: { locale } })
// The page source, for the checks jsdom cannot make (no layout, no media queries).
const source = readFileSync(new URL("../pages/[locale]/settings.astro", import.meta.url), "utf8")

afterEach(() => vi.unstubAllEnvs())

describe("Settings page (spec §7)", () => {
	it("is the Settings tab, with four groups", async () => {
		const doc = await settings("en")
		expect(doc.querySelector("h1")?.textContent).toBe("Settings")
		expect(
			doc.querySelector('nav[aria-label="Main"] [aria-current="page"]')?.textContent?.trim()
		).toBe("Settings")
		expect([...doc.querySelectorAll("main section > h2")].map((h) => h.textContent)).toEqual([
			"General",
			"Spoilers",
			"Your data",
			"About",
		])
	})

	it("uses the whole word in the title, without the tab label's soft hyphen", async () => {
		const doc = await settings("nb")
		expect(doc.querySelector("h1")?.textContent).toBe("Innstillinger")
		expect(doc.title).toBe("Innstillinger: språk, oppdateringer og data · Rookdex")
	})

	const languageGroup = (doc: Document) =>
		doc.querySelector('section[aria-labelledby="settings-general"]')

	it("shows the language as one row that opens the header's picker", async () => {
		const doc = await settings("nb")
		const group = languageGroup(doc)
		const pickers = group?.querySelectorAll("details[data-picker]")
		expect(pickers).toHaveLength(1)
		const summary = pickers?.[0].querySelector(":scope > summary")
		expect(summary?.querySelector(".row-label")?.textContent).toBe("Språk")
		expect(summary?.querySelector("[data-choice-value]")?.textContent).toBe("Norsk bokmål")
		expect(summary?.querySelector("svg.row-chevron")?.getAttribute("aria-hidden")).toBe("true")
		expect(group?.querySelector('[role="menu"], [role="menuitem"], select')).toBeNull()
	})

	it("lists System, English and Norsk bokmål, with this page's language current", async () => {
		const doc = await settings("nb")
		const list = languageGroup(doc)?.querySelector("details[data-picker] > ul.picker-list")
		expect(list?.getAttribute("aria-label")).toBe("Språk")
		const rows = [...(list?.querySelectorAll("a[data-picker-row]") ?? [])]
		expect(rows.map((a) => [a.getAttribute("data-picker-row"), a.getAttribute("href")])).toEqual([
			["", "/en/settings/"],
			["en", "/en/settings/"],
			["nb", "/nb/settings/"],
		])
		const current = list?.querySelectorAll('[aria-current="page"]')
		expect(current).toHaveLength(1)
		expect(current?.[0].textContent?.trim()).toBe("Norsk bokmål")
		expect(current?.[0].querySelector(".lang-check")).not.toBeNull()
	})

	it("ships the rows nearly every browser keeps shown, so About doesn't move on load", async () => {
		const doc = await settings("en")
		for (const selector of [
			"[data-storage-row]",
			"[data-usage-row]",
			"[data-backup-date]",
			"[data-backup-row]",
		]) {
			expect(doc.querySelector(selector)?.hasAttribute("hidden"), selector).toBe(false)
		}
		// Shown before the script wires them, so they stay off until it does.
		for (const selector of [
			"[data-persist-button]",
			"[data-backup-button]",
			"[data-restore-button]",
		]) {
			expect(doc.querySelector(selector)?.hasAttribute("disabled"), selector).toBe(true)
		}
		// Right after the Data list, so it can take out a row the browser can't back before paint.
		const prepaint = doc.querySelector('section[aria-labelledby="settings-data"] > dl + script')
		expect(prepaint?.textContent).toBe(settingsPrepaintScript())
	})

	it("ships the other browser-dependent rows hidden until the script decides", async () => {
		const doc = await settings("en")
		expect(doc.querySelector("[data-install-row]")?.hasAttribute("hidden")).toBe(true)
		expect(doc.querySelector("[data-update-check]")?.hasAttribute("hidden")).toBe(true)
		expect(doc.querySelector("[data-share-row]")?.hasAttribute("hidden")).toBe(true)
		expect(doc.querySelector("[data-removed-row]")?.hasAttribute("hidden")).toBe(true)
	})

	// The removed-items row's label names a profile, so the script writes it; it starts empty.
	const dataTerms = (doc: Document) =>
		[
			...doc.querySelectorAll(
				'section[aria-labelledby="settings-data"] dl > .row:not([data-removed-row]) > dt'
			),
		].map((dt) => dt.textContent?.trim())

	it.each(["en", "nb"] as const)(
		"ships the removed-items row in %s hidden after the backup rows, with the seed's retired items",
		async (locale) => {
			const doc = await settings(locale)
			const block = doc.getElementById("retired-items")
			expect(block?.getAttribute("type")).toBe("application/json")
			// The placeholders the released game never had (content research of 02.12.2026), the three
			// animals with no Progress entry, the four Activities guesses its venues and Stunts tiles
			// replaced (04.12.2026), the two Collections umbrella items split into their tiles (Kenton's
			// Treasures and Find Cars for Wyman), the 37 pre-launch vehicles with no Progress entry, read
			// straight from the vehicle files, the three Places umbrella items that each became a group of
			// their own, and the four Places entries round 5 (10.12.2026) found in the wrong group.
			const ids = (JSON.parse(block?.textContent ?? "") as { id?: string }[])
				.filter((item) => item.id)
				.map((item) => item.id)
			const retiredVehicles = readdirSync("src/seed/categories/vehicles")
				.filter((file) => file.endsWith(".json"))
				.flatMap((file) =>
					(
						JSON.parse(readFileSync(`src/seed/categories/vehicles/${file}`, "utf8")) as {
							items: { id: string; retired?: boolean }[]
						}
					).items
						.filter((item) => item.retired)
						.map((item) => item.id)
				)
			expect(retiredVehicles).toHaveLength(37)
			expect(ids.sort()).toEqual(
				[
					"collectibles/base-jumps",
					"collectibles/classic-car-collection",
					"collectibles/hidden-packages",
					"collectibles/letter-scraps",
					"collectibles/off-road-races",
					"collectibles/sea-races",
					"collectibles/spaceship-parts",
					"collectibles/street-races",
					"collectibles/stunt-jumps",
					"collectibles/sunken-treasure",
					"collectibles/time-trials",
					"places/gambit-bay",
					"places/kelly-county",
					"places/paradise-garage",
					"places/the-lake",
					"vehicles/pay-n-spray",
					"vehicles/vehicle-customization",
					"vehicles/vehicle-garages",
					// The three pre-launch animals no released Progress tab has.
					"wildlife/beaver",
					"wildlife/great-white-shark",
					"wildlife/loggerhead-sea-turtle",
					...retiredVehicles,
				].sort()
			)
			const row = doc.querySelector<HTMLElement>("[data-removed-row]")
			expect(doc.querySelector("[data-backup-row]")?.nextElementSibling).toBe(row)
			expect(row?.hasAttribute("hidden")).toBe(true)
			expect(row?.classList.contains("row-long")).toBe(true)
			expect(row?.querySelector("dt[data-removed-label]")?.textContent).toBe("")
			expect(row?.querySelector("dd > p[data-removed-text]")?.textContent).toBe("")
			// Seed names are English; profile names are the player's own text.
			expect(row?.querySelector("dd > ul")?.getAttribute("lang")).toBe(
				locale === "en" ? null : "en"
			)
		}
	)

	// Retires the seed's first live item as well; it fails if the page stops shipping
	// retiredItems(seedItems).
	it("ships a retired spoiler item as a hash in the data block (spoiler switch spec §3)", async () => {
		const { seedItems } = await import("../model/seed")
		const first = seedItems.find((item) => !item.retired)
		if (!first) throw new Error("The seed has no live item")
		vi.resetModules()
		vi.doMock("../model/seed", async (actual) => {
			const real = await actual<typeof import("../model/seed")>()
			return {
				...real,
				seedItems: real.seedItems.map((item) =>
					item.id === first.id ? { ...item, retired: true, spoiler: "story" as const } : item
				),
			}
		})
		try {
			const { default: Page } = await import("../pages/[locale]/settings.astro")
			const doc = await renderDoc(Page, { params: { locale: "en" } })
			const block = doc.getElementById("retired-items")
			// A spoiler item ships as a hash only: neither its id nor its name reaches the page (A19).
			expect(JSON.parse(block?.textContent ?? "")).toContainEqual({
				hash: retiredKey(first.id),
				spoiler: true,
			})
			expect(block?.textContent).not.toContain(first.id)
			expect(block?.textContent).not.toContain(first.name)
		} finally {
			vi.doUnmock("../model/seed")
			vi.resetModules()
		}
	})

	it("ships every removed-items message in nb", async () => {
		const row = (await settings("nb")).querySelector<HTMLElement>("[data-removed-row]")
		expect(row?.dataset.label).toBe("Fjernede elementer i {profile}")
		expect(row?.dataset.one).toBe(
			"{count} element du har krysset av, er fjernet fra lista. Avkrysningen din er tatt vare på."
		)
		expect(row?.dataset.other).toBe(
			"{count} elementer du har krysset av, er fjernet fra lista. Avkrysningene dine er tatt vare på."
		)
	})

	it("lists the backup rows before the one-profile link", async () => {
		expect(dataTerms(await settings("en"))).toEqual([
			"Stored",
			"Language choice",
			"Protected from clearing",
			"Space used",
			"Last backup",
			"All profiles",
			"One profile",
			"Privacy",
		])
		expect(dataTerms(await settings("nb"))).toEqual([
			"Lagret",
			"Språkvalg",
			"Beskyttet mot sletting",
			"Plass brukt",
			"Siste sikkerhetskopi",
			"Alle profiler",
			"Én profil",
			"Personvern",
		])
	})

	it("ships the Protect button shown, described by the note that says what it does", async () => {
		const doc = await settings("en")
		const row = doc.querySelector<HTMLElement>("[data-storage-row]")
		const button = row?.querySelector("button[data-persist-button]")
		expect(button?.textContent?.trim()).toBe("Protect")
		expect(button?.hasAttribute("hidden")).toBe(false)
		const note = doc.getElementById(button?.getAttribute("aria-describedby") ?? "")
		expect(note?.closest("[data-storage-row]")).toBe(row)
		expect(note?.hasAttribute("hidden")).toBe(false)
		expect(note?.textContent).toBe(
			"Asks your browser not to clear your progress when the device runs low on space. Installed apps usually get a yes."
		)
		expect(row?.querySelector('[role="status"]')?.textContent).toBe("")
		expect(row?.dataset.granted).toBe("Protected. Your browser will keep your data.")
		expect(row?.dataset.refused).toBe("Your browser said no. Install Rookdex or back up often.")
	})

	it("ships Back up and Restore with an empty status and every message", async () => {
		const doc = await settings("nb")
		const root = doc.querySelector<HTMLElement>("[data-backup]")
		const row = root?.querySelector("[data-backup-row]")
		expect(row?.querySelector("[data-backup-button]")?.textContent?.trim()).toBe("Ta kopi")
		expect(row?.querySelector("[data-restore-button]")?.textContent?.trim()).toBe("Gjenopprett")
		expect(row?.querySelector('[role="status"]')?.textContent).toBe("")
		expect(row?.querySelector('input[type="file"]')?.getAttribute("accept")).toBe(
			".json,application/json"
		)
		expect(root?.dataset.never).toBe("Aldri")
		expect(root?.dataset.saved).toBe("Sikkerhetskopien er lagret som {file}.")
		expect(root?.dataset.errorNewerVersion).toBe(
			"Filen kommer fra en nyere Rookdex. Last inn siden på nytt for å oppdatere, og prøv igjen."
		)
		for (const key of [
			"nothing",
			"errorStorage",
			"errorTooLarge",
			"errorNotJson",
			"errorNotExport",
			"errorTooMany",
			"importedOne",
			"importedOther",
			"restoredOne",
			"restoredOther",
		]) {
			expect(root?.dataset[key], key).toBeTruthy()
		}
	})

	it.each([
		[
			"en",
			"Android app",
			"Coming to Google Play for everyone soon. Until then, install Rookdex from your browser.",
		],
		[
			"nb",
			"Android-app",
			"Kommer snart på Google Play for alle. Til da kan du installere Rookdex fra nettleseren.",
		],
	] as const)(
		"says the Android app is coming to Google Play on the website in %s",
		async (locale, term, note) => {
			const doc = await settings(locale)
			const row = doc.querySelector("#about [data-play-row]")
			expect(row?.querySelector("dt")?.textContent).toBe(term)
			expect(row?.querySelector("dd")?.textContent?.trim()).toBe(note)
			expect(row?.hasAttribute("hidden")).toBe(false)
		}
	)

	it("stacks rows with long buttons on a phone, so no label wraps inside its button", async () => {
		const doc = await settings("nb")
		for (const selector of ["[data-update-check]", "[data-backup-row]"]) {
			const row = doc.querySelector(selector)
			expect(row?.classList.contains("row-long"), selector).toBe(true)
			expect(row?.querySelector(".row-buttons > button.row-button"), selector).not.toBeNull()
		}
	})

	it("gives the update check a button and an empty status line with its messages", async () => {
		const doc = await settings("nb")
		const row = doc.querySelector<HTMLElement>("[data-update-check]")
		expect(row?.querySelector("button[data-update-check-button]")?.textContent?.trim()).toBe(
			"Se etter oppdateringer"
		)
		expect(row?.querySelector('[role="status"]')?.textContent).toBe("")
		expect(row?.dataset.checking).toBe("Sjekker …")
		expect(row?.dataset.current).toBe("Du har nyeste versjon")
		expect(row?.dataset.ready).toBe("Ny versjon er klar")
		expect(row?.dataset.failed).toBe("Kunne ikke sjekke. Prøv igjen når du er på nett.")
	})

	it("shares the site's address, with the tagline as the text", async () => {
		const doc = await settings("en")
		const row = doc.querySelector<HTMLElement>("[data-share-row]")
		expect(row?.querySelector("button")?.textContent?.trim()).toBe("Share Rookdex")
		expect(row?.dataset.url).toBe("https://rookdex.app")
		expect(row?.dataset.title).toBe("Rookdex")
		expect(row?.dataset.text).toBe(
			"A GTA VI companion. Track what you find, see what is confirmed."
		)
	})

	it("ends the page with the delete box, after About and the trademark note", async () => {
		const doc = await settings("en")
		const last = doc.querySelector("main")?.lastElementChild
		expect(last?.id).toBe("delete-data")
		expect(last?.hasAttribute("data-delete")).toBe(true)
		expect(last?.previousElementSibling?.id).toBe("about")
		expect(doc.querySelector('section[aria-labelledby="settings-data"] [data-delete]')).toBeNull()
	})

	it("lets each row's one link fill the row", async () => {
		const doc = await settings("en")
		const linked = [...doc.querySelectorAll("main dl > .row")].filter((row) =>
			row.querySelector("dd a")
		)
		expect(linked.length).toBeGreaterThan(0)
		for (const row of linked) {
			expect(row.classList.contains("row-linked")).toBe(true)
			expect(row.querySelectorAll("dd a")).toHaveLength(1)
		}
	})

	it("ends internal and mail links with a chevron and keeps the ↗ on external ones", async () => {
		const doc = await settings("en")
		for (const link of doc.querySelectorAll("main dl > .row dd a")) {
			const external = link.getAttribute("target") === "_blank"
			expect(link.querySelector(".ext-icon") !== null).toBe(external)
			expect(link.querySelector(".row-chevron") !== null).toBe(!external)
		}
	})

	it("points export and import at the Tracker's profile menu", async () => {
		const doc = await settings("en")
		const link = [...doc.querySelectorAll("main a")].find(
			(a) => a.textContent === "Profile menu in Tracker"
		)
		expect(link?.getAttribute("href")).toBe("/en/tracker/")
	})

	it.each(["en", "nb"] as const)(
		"ends Your data with a link to the privacy page in %s",
		async (locale) => {
			const doc = await settings(locale)
			const rows = [...doc.querySelectorAll('section[aria-labelledby="settings-data"] dl > .row')]
			const last = rows.at(-1)
			expect(last?.querySelector("dt")?.textContent).toBe(
				locale === "en" ? "Privacy" : "Personvern"
			)
			const link = last?.querySelector("dd a")
			expect(link?.textContent).toBe(locale === "en" ? "Privacy policy" : "Personvernerklæring")
			expect(link?.getAttribute("href")).toBe(`/${locale}/privacy/`)
		}
	)

	it("puts Cancel first in the delete dialog, with an alert for its messages", async () => {
		const doc = await settings("en")
		const buttons = [...doc.querySelectorAll("dialog button")].map((b) => b.textContent?.trim())
		expect(buttons).toEqual(["Cancel", "Delete everything"])
		expect(doc.querySelector('dialog [role="alert"]')?.textContent).toBe("")
	})

	it("keeps the success status in the page, empty, outside the dialog", async () => {
		const doc = await settings("en")
		const status = doc.querySelector('[role="status"][data-delete-status]')
		expect(status?.textContent).toBe("")
		expect(status?.closest("dialog")).toBeNull()
	})

	const rowsOf = (doc: Document) => [...doc.querySelectorAll("#about dl > div")]
	const label = (row: Element) => row.querySelector("dt")?.textContent

	it("names the About group and gives it the #about anchor, install first", async () => {
		const doc = await settings("en")
		const about = doc.getElementById("about")
		expect(about?.tagName).toBe("SECTION")
		expect(doc.getElementById(about?.getAttribute("aria-labelledby") ?? "")?.textContent).toBe(
			"About"
		)
		expect(rowsOf(doc).map(label)).toEqual([
			"Install",
			"Android app",
			"Version",
			"Updates",
			"Share",
			"Feedback",
			"Source code",
			"Code license",
			"Guide license",
			"Takedown and legal",
		])
		expect(rowsOf(doc)[0].hasAttribute("data-install-row")).toBe(true)
		expect(about?.querySelector("p.note")?.textContent).toBe(
			"All trademarks belong to their owners."
		)
	})

	it("links the license, the repository and the legal address", async () => {
		const doc = await settings("nb")
		const rows = rowsOf(doc)
		const href = (i: number) => rows[i].querySelector("dd a")?.getAttribute("href")
		expect(href(5)).toBe("mailto:feedback@rookdex.app")
		expect(href(6)).toBe("https://github.com/rookdex/rookdex")
		expect(rows[7].querySelector("dd")?.textContent?.trim()).toBe("MIT")
		expect(href(8)).toBe("https://creativecommons.org/licenses/by-sa/4.0/")
		expect(href(9)).toBe("mailto:legal@rookdex.app")
		expect(rows.map(label).slice(3)).toEqual([
			"Oppdateringer",
			"Del",
			"Tilbakemelding",
			"Kildekode",
			"Kodelisens",
			"Guidelisens",
			"Fjerning og juridisk",
		])
	})

	it("links the version's commit when the build has a sha", async () => {
		const sha = "0123456789abcdef0123456789abcdef01234567"
		vi.stubEnv("GITHUB_SHA", sha)
		const doc = await settings("en")
		const dd = rowsOf(doc)[2].querySelector("dd")
		expect(dd?.textContent?.replace(/\s+/g, " ").trim()).toBe(
			`${pkg.version} · 0123456 (opens in a new tab)`
		)
		expect(dd?.querySelector("a")?.getAttribute("href")).toBe(
			`https://github.com/rookdex/rookdex/commit/${sha}`
		)
	})

	it("keeps a dev build's version as plain text", async () => {
		vi.stubEnv("GITHUB_SHA", "")
		const doc = await settings("en")
		const dd = rowsOf(doc)[2].querySelector("dd")
		expect(dd?.textContent?.trim()).toBe(`${pkg.version} · dev`)
		expect(dd?.querySelector("a")).toBeNull()
	})

	it("ships the System row first and hidden, with each language's Settings URL", async () => {
		const doc = await settings("en")
		const first = languageGroup(doc)?.querySelector(".picker-list > li")
		expect(first?.hasAttribute("data-system-item")).toBe(true)
		expect(first?.hasAttribute("hidden")).toBe(true)
		expect(JSON.parse(first?.querySelector("a")?.getAttribute("data-hrefs") ?? "")).toEqual({
			en: "/en/settings/",
			nb: "/nb/settings/",
		})
	})

	it("names the language choice among what this browser keeps", async () => {
		const doc = await settings("en")
		const terms = [...doc.querySelectorAll('section[aria-labelledby="settings-data"] dt')].map(
			(dt) => dt.textContent?.trim()
		)
		expect(terms).toContain("Language choice")
	})

	it("tells people the install and hint choices stay", async () => {
		const doc = await settings("en")
		expect(doc.querySelector("dialog")?.textContent).toContain(
			"Your choices about the install prompt and hints stay, so they do not return."
		)
	})

	it.each(["en", "nb"] as const)(
		"passes axe in %s with every browser-dependent row and button shown",
		async (locale) => {
			const doc = await settings(locale)
			for (const el of doc.querySelectorAll("main [hidden]")) {
				if (!el.closest("[data-picker]")) el.removeAttribute("hidden")
			}
			expect(await axeViolations(doc.documentElement.outerHTML)).toEqual([])
		}
	)
})

// jsdom has no layout, so this reads the page's style source. Measured in Chromium on 01.12.2026:
// at 320 px and 200 % text the side-by-side rows reached x 350 (en) and x 331 (nb).
describe("Settings rows at large text", () => {
	it("stacks label over value by default and puts them side by side only from 18em", () => {
		expect(source).toMatch(/\n\tdl \.row \{\s*display: grid;\s*grid-template-columns: 1fr;/)
		const wide = source.slice(source.indexOf("@media (min-width: 18em) {"))
		expect(wide).toMatch(/^@media \(min-width: 18em\) \{\s*\.row \{\s*flex-direction: row;/)
		expect(wide).toMatch(/dl \.row \{\s*grid-template-columns: minmax\(min-content, 1fr\) auto;/)
	})
})

describe("Google Play row in the installed app", () => {
	const standalone = source.slice(source.indexOf("@media (display-mode: standalone) {"))

	it("hides the row", () => {
		expect(standalone).toMatch(
			/^@media \(display-mode: standalone\) \{\s*\.rows > \[data-play-row\] \{\s*display: none;\s*\}\s*\}/
		)
	})
})

// Measured in Chromium on 14.12.2026 at 320 and 1280 px, in the browser and with the standalone
// rule forced on: each label and value list shows 1 px lines between its shown rows only. At 320 px
// and 200 % text no row grows past its card, before or after the gap rewrite.
describe("Settings row separators", () => {
	it("draws them as a 1 px grid gap over the border color, never as row borders", () => {
		expect(source).toMatch(
			/\n\tdl\.rows \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\);\s*gap: 1px;\s*background: var\(--border\);\s*overflow: hidden;\s*\}/
		)
		expect(source).toMatch(/\n\t\.row \{[^}]*background: var\(--bg-raised\);/)
		expect(source).not.toMatch(/\.row[\w.:-]*\s*\{[^}]*(border-(top|block-start)|box-shadow)/)
	})

	it("keeps them in forced colors and rounds the one row whose list doesn't clip", () => {
		expect(source).toMatch(
			/@media \(forced-colors: active\) \{\s*dl\.rows > \.row \{\s*outline: 1px solid CanvasText;\s*\}\s*\}/
		)
		expect(source).toMatch(
			/\n\t\.row\.spoiler-row \{[^}]*border-radius: calc\(var\(--radius\) - 1px\);/
		)
	})
})

describe("Delete all and the Spoilers box (spoiler switch spec §2, A23)", () => {
	it("runs the removed-row refresh and the spoiler sync in one onDeleted callback", () => {
		expect(source).toMatch(
			/wireDeleteDialog\(danger, .*, \(\) => \{\s*refreshRemoved\?\.\(\)\s*syncSpoilers\(\)\s*\}\)/
		)
	})
})

describe("the Spoilers section (spoiler switch spec §2)", () => {
	it("ships a checked switch with its hint, its status region and its pre-paint", async () => {
		const doc = await settings("en")
		const section = doc.querySelector('section[aria-labelledby="settings-spoilers"]') as HTMLElement
		const box = section.querySelector<HTMLInputElement>("input[type=checkbox][data-spoiler-switch]")
		expect(box?.checked).toBe(true)
		expect(box?.getAttribute("autocomplete")).toBe("off")
		expect(section.querySelector("label")?.textContent?.trim()).toBe("Hide spoilers")
		const hint = doc.getElementById(box?.getAttribute("aria-describedby") ?? "")
		expect(hint?.textContent).toBe(
			"Story items stay hidden until you show them. Counts always include them."
		)
		expect(section.querySelector('[role="status"][data-spoiler-status]')).not.toBeNull()
		expect(section.querySelector("script")?.textContent).toBe(spoilerSettingPrepaintScript())
		expect(section.dataset.blocked).toBe(
			"Couldn't save. Your browser blocks storage, so spoilers stay hidden on the next page."
		)
	})
	it("speaks Norwegian on nb", async () => {
		const doc = await settings("nb")
		expect(doc.querySelector("#settings-spoilers")?.textContent).toBe("Spoilere")
		expect(doc.querySelector("[data-spoiler-switch]")?.closest("label")?.textContent?.trim()).toBe(
			"Skjul spoilere"
		)
	})
	it("gives the retired row its hidden-item text", async () => {
		const doc = await settings("en")
		expect(doc.querySelector<HTMLElement>("[data-removed-row]")?.dataset.hiddenItem).toBe(
			"A hidden item"
		)
	})
})
