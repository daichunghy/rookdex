import { describe, expect, it } from "vitest"
import { translator } from "../i18n"
import Privacy from "../pages/[locale]/privacy.astro"
import { axeViolations } from "./axe"
import { renderDoc } from "./render"

const page = (locale: "en" | "nb") => renderDoc(Privacy, { params: { locale } })
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim()

describe("Privacy page (Android spec §3)", () => {
	it("is a sub-page of Settings, so the Settings tab stays lit", async () => {
		const doc = await page("en")
		expect(doc.querySelector("h1")?.textContent).toBe("Privacy policy")
		const lit = doc.querySelector('nav[aria-label="Main"] [aria-current]')
		expect(text(lit)).toBe("Settings")
		expect(lit?.getAttribute("aria-current")).toBe("true")
	})

	it("is labeled a privacy policy in its heading and search title (Play User Data policy)", async () => {
		expect((await page("en")).title).toBe(
			"Privacy policy: your data stays on your device · Rookdex"
		)
		const nb = await page("nb")
		expect(nb.title).toBe("Personvernerklæring: dataene dine blir på enheten · Rookdex")
		expect(nb.querySelector("h1")?.textContent).toBe("Personvern\u00aderklæring")
	})

	it.each(["en", "nb"] as const)(
		"names the legal basis, processor and right to complain in %s",
		async (locale) => {
			const { t } = translator(locale)
			const doc = await page(locale)
			expect(
				doc.querySelector('section[aria-labelledby="privacy-hosting"]')?.textContent
			).toContain(t("privacy.hostingBasis"))
			expect(doc.querySelector('section[aria-labelledby="privacy-who"]')?.textContent).toContain(
				t("privacy.rights")
			)
		}
	)

	it.each(["en", "nb"] as const)(
		"states the right to object in its own paragraph under Hosting in %s (GDPR Art. 21(4))",
		async (locale) => {
			const { t } = translator(locale)
			const doc = await page(locale)
			const paragraphs = [
				...doc.querySelectorAll('section[aria-labelledby="privacy-hosting"] p'),
			].map((p) => text(p))
			expect(paragraphs).toContain(t("privacy.object"))
		}
	)

	it.each(["en", "nb"] as const)(
		"does not claim the Android app always opens in Chrome in %s",
		async (locale) => {
			const { t } = translator(locale)
			const doc = await page(locale)
			const body = text(doc.querySelector('section[aria-labelledby="privacy-android"] p'))
			expect(body).toBe(t("privacy.androidBody"))
			expect(body).not.toMatch(/(through|gjennom) Chrome/)
		}
	)

	it.each(["en", "nb"] as const)(
		"says what the Android app asks Google Play at launch in %s (age signals spec)",
		async (locale) => {
			const { t } = translator(locale)
			const doc = await page(locale)
			const paragraphs = [
				...doc.querySelectorAll('section[aria-labelledby="privacy-android"] p'),
			].map((p) => text(p))
			expect(paragraphs[1]).toBe(t("privacy.androidAgeCheck"))
			if (locale === "en") {
				expect(paragraphs[1]).toBe(
					"Each time it starts, the Android app asks Google Play whether a law where you live requires an age check. Only where it does, it asks Google Play for an age signal (your age range and related details, such as whether a parent approved a change), and it never stores or sends the answer."
				)
			}
		}
	)

	it.each(["en", "nb"] as const)("has the nine sections in order in %s", async (locale) => {
		const { t } = translator(locale)
		const doc = await page(locale)
		expect([...doc.querySelectorAll("main section > h2")].map((h) => h.textContent)).toEqual([
			t("privacy.storedTitle"),
			t("privacy.trackingTitle"),
			t("privacy.securityTitle"),
			t("privacy.hostingTitle"),
			t("privacy.linksTitle"),
			t("privacy.emailTitle"),
			t("privacy.androidTitle"),
			t("privacy.deleteTitle"),
			t("privacy.whoTitle"),
		])
		for (const section of doc.querySelectorAll("main section")) {
			const id = section.getAttribute("aria-labelledby")
			expect(id && doc.getElementById(id)?.tagName).toBe("H2")
		}
	})

	it("dates the text in each language's own format", async () => {
		expect(text((await page("en")).querySelector(".meta"))).toMatch(
			/^Last updated \d{1,2} [A-Z][a-z]+ 20\d\d$/
		)
		expect(text((await page("nb")).querySelector(".meta"))).toMatch(
			/^Sist oppdatert \d{1,2}\. [a-zæøå]+ 20\d\d$/
		)
	})

	it("lists the three things stored on the device", async () => {
		const doc = await page("en")
		const items = [...doc.querySelectorAll('section[aria-labelledby="privacy-stored"] li')]
		expect(items.map((li) => li.textContent)).toEqual([
			"Your profiles and what you have ticked off (IndexedDB).",
			'Which profile is active, the language you picked, which items you ticked on the checklist from before launch, whether Hide found is on in the tracker, whether spoilers are shown, which hidden lists you opened, when you last saved a backup and how many ticks you made since (the backup reminder counts them, and "Not now" sets the count back to zero), and two notes that a message was already shown: the install prompt and the storage hint (localStorage). Two things are kept only until you close the tab (sessionStorage): that you chose "update later", and what you filtered, folded and searched for in the tracker and how far down you had scrolled.',
			"An offline copy of the site, so it works without a network (the service worker cache).",
		])
	})

	it.each(["en", "nb"] as const)(
		"names the Settings button by its own label and links to it in %s",
		async (locale) => {
			const { t } = translator(locale)
			const doc = await page(locale)
			const section = doc.querySelector('section[aria-labelledby="privacy-delete"]')
			expect(section?.textContent).toContain(t("settings.deleteAll"))
			expect(section?.querySelector("a")?.getAttribute("href")).toBe(
				`/${locale}/settings/#delete-data`
			)
		}
	)

	it.each(["en", "nb"] as const)(
		"says uninstalling the app keeps the data in %s",
		async (locale) => {
			const doc = await page(locale)
			const section = doc.querySelector('section[aria-labelledby="privacy-delete"]')
			expect(section?.textContent).toContain(
				locale === "en"
					? "Uninstalling the Android app does not do this"
					: "Å avinstallere Android-appen gjør ikke dette"
			)
		}
	)

	it.each(["en", "nb"] as const)("names everything Delete all removes in %s", async (locale) => {
		const doc = await page(locale)
		const section = doc.querySelector('section[aria-labelledby="privacy-delete"]')
		expect(section?.textContent).toContain(
			locale === "en"
				? "It deletes your profiles and progress, which profile is active, your language choice, the checklist from before launch, whether Hide found is on, whether spoilers are shown and which hidden lists you opened, and your last backup date with the reminder's tick count."
				: "Det sletter profilene og fremgangen din, hvilken profil som er aktiv, språkvalget ditt, sjekklisten fra før lansering, om Skjul funnet er på, om spoilere vises og hvilke skjulte lister du har åpnet, og datoen for siste sikkerhetskopi med påminnelsens telling."
		)
	})

	it("links Cloudflare's and Chrome's policies out in a new tab", async () => {
		const doc = await page("nb")
		const hrefs = [...doc.querySelectorAll('main a[target="_blank"]')].map((a) =>
			a.getAttribute("href")
		)
		expect(hrefs).toEqual([
			"https://www.cloudflare.com/privacypolicy/",
			"https://support.google.com/chrome/answer/14225066",
		])
		expect(
			text(doc.querySelector('a[href="https://www.cloudflare.com/privacypolicy/"]'))
		).toContain("(på engelsk)")
	})

	it("names who runs Rookdex and gives the contact address", async () => {
		const doc = await page("en")
		const section = doc.querySelector('section[aria-labelledby="privacy-who"]')
		expect(section?.textContent).toContain("Rookdex is run by Malin Fossum in Norway.")
		expect(section?.querySelector('a[href="mailto:legal@rookdex.app"]')?.textContent).toBe(
			"legal@rookdex.app"
		)
	})

	it.each(["en", "nb"] as const)(
		"says what happens to an email in %s, with both addresses",
		async (locale) => {
			const { t } = translator(locale)
			const doc = await page(locale)
			const section = doc.querySelector('section[aria-labelledby="privacy-email"]')
			expect(text(section?.querySelector("p"))).toBe(t("privacy.emailBody"))
			for (const address of ["feedback@rookdex.app", "legal@rookdex.app"]) {
				expect(t("privacy.emailBody")).toContain(address)
			}
		}
	)

	it.each([
		["en", "whether spoilers are shown"],
		["nb", "om spoilere vises"],
	] as const)(
		"names the spoiler choice in the stored and delete sections in %s (spoiler switch spec §8)",
		async (locale, phrase) => {
			const doc = await page(locale)
			expect(text(doc.querySelector('section[aria-labelledby="privacy-stored"]'))).toContain(phrase)
			expect(text(doc.querySelector('section[aria-labelledby="privacy-delete"]'))).toContain(phrase)
		}
	)

	it("has no axe violations in either language", async () => {
		for (const locale of ["en", "nb"] as const) {
			const doc = await page(locale)
			expect(await axeViolations(`<!doctype html>${doc.documentElement.outerHTML}`)).toEqual([])
		}
	})

	it("uses an axe harness that can go red", async () => {
		expect(
			await axeViolations(
				'<!doctype html><html lang="en"><title>x</title><main><img src="a.png"></main></html>'
			)
		).toContain("image-alt")
	})
})
