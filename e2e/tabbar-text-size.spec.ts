import { expect, test } from "@playwright/test"

for (const locale of ["en", "nb"]) {
	test(`desktop tabs fit at 768 px with double-size text (${locale})`, async ({ page }) => {
		await page.setViewportSize({ width: 768, height: 900 })
		const session = await page.context().newCDPSession(page)
		await session.send("Page.setFontSizes", {
			fontSizes: { standard: 32, fixed: 26 },
		})
		await page.goto(`/${locale}/settings/`)
		await page.evaluate(() => document.fonts.ready)

		const bar = page.locator(".tabbar")
		const tabs = bar.locator("a.tab:visible")
		await expect(tabs).toHaveCount(7)
		const geometry = await bar.evaluate((element) => {
			const links = Array.from(element.querySelectorAll<HTMLAnchorElement>("a.tab")).filter(
				(link) => link.getClientRects().length > 0
			)
			const rowTops = new Set(links.map((link) => Math.round(link.getBoundingClientRect().top)))
			return {
				viewWidth: document.documentElement.clientWidth,
				pageWidth: document.documentElement.scrollWidth,
				rightmost: Math.round(Math.max(...links.map((link) => link.getBoundingClientRect().right))),
				rows: rowTops.size,
			}
		})
		expect(geometry.pageWidth).toBeLessThanOrEqual(geometry.viewWidth)
		expect(geometry.rightmost).toBeLessThanOrEqual(geometry.viewWidth)
		expect(geometry.rows).toBeGreaterThan(1)

		const current = bar.locator("a[aria-current='page']:visible")
		await expect(current).toHaveCount(1)
		const marker = await current.evaluate((link) => {
			const style = getComputedStyle(link, "::after")
			return {
				row: Math.round(link.getBoundingClientRect().top),
				firstRow: Math.round(
					link.closest(".tabbar")?.querySelector("a.tab")?.getBoundingClientRect().top ?? 0
				),
				present: style.content !== "none" && Number.parseFloat(style.height) > 0,
			}
		})
		expect(marker.row).toBeGreaterThan(marker.firstRow)
		expect(marker.present).toBe(true)

		for (let attempt = 0; attempt < 20; attempt += 1) {
			if (await current.evaluate((link) => link === document.activeElement)) break
			await page.keyboard.press("Tab")
		}
		await expect(current).toBeFocused()
		const focus = await current.evaluate((link) => {
			const style = getComputedStyle(link)
			return {
				keyboard: link.matches(":focus-visible"),
				drawn:
					(style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0) ||
					style.boxShadow !== "none",
			}
		})
		expect(focus).toEqual({ keyboard: true, drawn: true })
	})
}
