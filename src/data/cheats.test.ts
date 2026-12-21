import { describe, expect, it } from "vitest"
import { cheatFileSchema, cheatSections } from "../model/cheats"
import { outletOf } from "../model/outlet"
import { allowlist } from "../model/seed"
import { resolveTier } from "../model/tiers"
import raw from "./cheats.json"

const data = cheatFileSchema.parse(raw)

describe("cheats.json (guides-nav spec §4.3, §6.1)", () => {
	it("holds 61 cheats in the five groups, 10, 11, 21, 3 and 16", () => {
		expect(data.cheats).toHaveLength(61)
		const sections = cheatSections(data.groups, data.cheats)
		expect(sections.map((s) => [s.group.id, s.cheats.length])).toEqual([
			["player", 10],
			["combat", 11],
			["spawn-vehicle", 21],
			["environment", 3],
			["screen-filters", 16],
		])
	})

	it("gives every cheat a unique id", () => {
		const ids = data.cheats.map((cheat) => cheat.id)
		expect(new Set(ids).size).toBe(ids.length)
	})

	it("cites only allowlisted outlets", () => {
		const urls = [
			...data.groups.flatMap((g) => g.sources),
			...data.cheats.flatMap((c) => [...(c.input?.sources ?? []), ...(c.unlock?.sources ?? [])]),
		].map((s) => s.url)
		for (const url of urls)
			expect(["official", "press"], url).toContain(resolveTier(url, allowlist))
	})

	it("uses one page per outlet across each cheat's fields", () => {
		for (const cheat of data.cheats) {
			const pagesByOutlet = new Map<string, Set<string>>()
			for (const { url } of [...(cheat.input?.sources ?? []), ...(cheat.unlock?.sources ?? [])]) {
				const outlet = outletOf(url)
				const { pathname, search } = new URL(url)
				const pages = pagesByOutlet.get(outlet) ?? new Set<string>()
				pages.add(pathname + search)
				pagesByOutlet.set(outlet, pages)
			}
			for (const [outlet, pages] of pagesByOutlet) {
				expect(
					[...pages],
					`${cheat.id}: ${outlet} must cite one page across input and unlock`
				).toHaveLength(1)
			}
		}
	})

	it("keeps the spawn-only vehicles on their cheat cards (spec §4.2)", () => {
		const names = data.cheats.filter((c) => c.group === "spawn-vehicle").map((c) => c.name)
		expect(names).toEqual(expect.arrayContaining(["Airboat 09", "Inflatable Flamingo"]))
	})
})
