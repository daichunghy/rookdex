import { expect, test } from "@playwright/test"

for (const locale of ["en", "nb"]) {
	test(`tracker sources fit enlarged text in ${locale}`, async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 850 })
		const cdp = await page.context().newCDPSession(page)
		await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 32 } })
		await page.goto(`/${locale}/tracker/sources/`)
		await page.evaluate(() => document.fonts.ready)
		await expect(page.locator(".source-section").first()).toBeVisible()
		const sizes = await page.evaluate(() => ({
			page: document.documentElement.scrollWidth,
			view: document.documentElement.clientWidth,
		}))
		expect(sizes.page).toBeLessThanOrEqual(sizes.view)
		const chips = page.locator(".chip-list")
		expect(await chips.evaluate((list) => list.scrollWidth > list.clientWidth)).toBe(true)
	})
}
