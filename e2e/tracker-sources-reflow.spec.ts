import { expect, test } from "@playwright/test"

for (const locale of ["en", "nb"]) {
	test(`tracker sources fit at 320 px with double-size text (${locale})`, async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 900 })
		const session = await page.context().newCDPSession(page)
		await session.send("Page.setFontSizes", {
			fontSizes: { standard: 32, fixed: 26 },
		})
		await page.goto(`/${locale}/tracker/sources/`, { waitUntil: "domcontentloaded" })
		await page.evaluate(() => document.fonts.ready)

		const geometry = await page.locator("main").evaluate((element) => {
			const cards = Array.from(element.querySelectorAll(".source-entry")).filter(
				(card) => card.getClientRects().length > 0
			)
			return {
				textSize: getComputedStyle(document.documentElement).fontSize,
				viewWidth: document.documentElement.clientWidth,
				pageWidth: document.documentElement.scrollWidth,
				cards: cards.length,
				rightmostCard: Math.ceil(
					Math.max(...cards.map((card) => card.getBoundingClientRect().right))
				),
			}
		})
		expect(geometry.textSize).toBe("32px")
		expect(geometry.cards).toBeGreaterThan(0)
		expect(geometry.pageWidth).toBeLessThanOrEqual(geometry.viewWidth)
		expect(geometry.rightmostCard).toBeLessThanOrEqual(geometry.viewWidth)
	})
}
