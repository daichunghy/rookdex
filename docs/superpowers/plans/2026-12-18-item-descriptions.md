# Item descriptions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every item card says what the item is in a line a player can trust: source notes move to their own field, a gaps list names every item still waiting, a CI ratchet stops a shipped item from losing its description, and the January research fills the list group by group.

**Architecture:** Part A is one groundwork PR. It adds an optional `sourceNote` field, shows it inside the Dex card's folded Sources row, moves the source notes out of `description` after my hand sort, and adds `src/seed/missing-descriptions.txt` with two checks: a seed test that keeps it true, and a ratchet in the existing `shipped-ids` CI job that compares it with main's copy. Part B is the January content flow: one research agent and one fresh checker agent per group, a deterministic copy check, and about 20 content PRs that shrink the list.

**Tech Stack:** Astro 5, TypeScript, Zod 4 (via `astro/zod`), Vitest with jsdom, Biome, GitHub Actions, Node 24 scratch scripts, Playwright (headless Chromium) for measuring.

**Spec:** `docs/superpowers/specs/2026-12-18-item-descriptions-design.md` (section numbers below point there).

## Global Constraints

- **Seed text is English**, US spelling, no em dashes, my own words. Commits and PR text are first person, with no AI attribution and no `Co-Authored-By` line.
- **`sourceNote`:** optional, `text(TEXT.sourceNote)` with `TEXT.sourceNote = 300`: trimmed, non-empty, no URLs, no markup. `description` keeps its schema.
- **Description length:** one sentence, aiming under 120 characters; a second sentence only for a fact the player needs (where it is, how to unlock it); 300 is the hard cap.
- **No placeholder text.** An item with no verified description shows name and meta only, and its id is on the gaps list.
- **Gaps list:** `src/seed/missing-descriptions.txt`, one id per line, sorted by code point (JavaScript's default `sort()`, the same as `LC_ALL=C sort`), a `#` comment header, read by `parseShipped`.
- **An item that has a description on main can never lose it.** New items may join the list.
- **The tracker never shows a source note.** `buildChunks` and `buildIndex` keep their field allowlists; nothing new reaches `/data/`.
- **Dex card note:** `<div class="source-note" data-nosnippet><p lang={itemLang}>` first inside `.card-sources`, above the `SourceList`, muted, at the row's 13 px (0.8125rem), no label. The summary stays "Sources (n)" and counts sources only.
- **Measured at** 320, 768, 1024, 1280, 1600 and 1920 px and at 200 % text, with the Sources row open and closed, using a 300-character note.
- **Spoilers:** mission names are allowed in a description. Plot events and character fates never go in a description or a source note; they go in a `gate` tip (at most 3 tips per item).
- **Fetching:** user agent `rookdex-link-check (+https://github.com/rookdex/rookdex)`, `robots.txt` respected, at least 1 s between requests to one host, bot-protected pages skipped, mygta.gg never fetched. A new page may only come from a host already in `allowlist.json`.
- **Where to work:** build branches live in the worktree `../rookdex-lf` (a worktree of main). Run `npm run lint` (= `biome ci .`) there. The Stop hook runs `npm test` in the main checkout, not the worktree.
- **Gates:** the groundwork PR touches `.github/workflows/ci.yml`, so its review gate is `/code-review xhigh`. Content PRs get `/code-review high`. After any forked `/code-review`, run `git status -sb` before committing (it can leave a detached HEAD). Only `ward / gate` and `shipped-ids` are required checks; I merge by hand.
- **Tooling traps:** write test and script files with the Write or Edit tool, never a Bash heredoc (heredocs halve backslashes). Scratch scripts are Node, never Python (Python on Windows writes CRLF). PR bodies go to a unique temp file. Scratch lives in `.superpowers/descriptions/` (gitignored) and is deleted and reported when the PR is open.

## Review Focus

- **A gaps list saved on Windows** with CRLF line ends or a byte order mark must read exactly like LF. Pinned in Task 3.
- **A 300-character note with a long unbroken word** (a run-together name) at 320 px and 200 % text must wrap inside the card with no sideways scroll. Pinned in Task 2 (CSS rule) and measured in Task 8.
- **Google showing a source note as the page's search snippet** ("Only one guide names this store so far") would read as noise. The note sits in a `<div data-nosnippet>` (Google honors the attribute on div, span and section only), like the gate tips. Pinned in Task 2. The wrapper is my addition to the spec's markup; it changes nothing on screen.
- **A rename whose old id was already retired on main without a description** fails the ratchet, because main's list never holds retired ids. That is the strict reading of § 5 and I keep it: the fix is to write a description for the new item, which is the goal anyway. The error message says so. Pinned in Task 5.
- **The Sources summary with a note present** must still say "Sources (n)" with n = sources only. Pinned in Task 2.

---

# Part A: the groundwork PR

All of Part A happens on one branch in `../rookdex-lf`.

### Task 1: The `sourceNote` field, kept off the tracker

**Files:**
- Modify: `src/model/limits.ts` (the `TEXT` object)
- Modify: `src/model/schema.ts` (`itemInputSchema`, after `description`)
- Test: `src/model/schema.test.ts` (inside `describe("itemInputSchema")`)
- Test: `src/model/seedBuild.test.ts` (new `describe` at the end)
- Test: `src/model/seedDelivery.test.ts` (new `describe` after `buildIndex (spec §10 index shape)`)

**Interfaces:**
- Consumes: nothing new.
- Produces: `TEXT.sourceNote = 300`; `ItemInput.sourceNote?: string`, and with it `SeedItem.sourceNote?: string` (the type derives from `ItemInput`). `buildItem` already spreads the rest of the input into the `SeedItem`, so no build code changes.

- [ ] **Step 0: Start the branch**

```bash
cd ../rookdex-lf
git fetch origin
git switch -c feat/item-descriptions-groundwork origin/main
npm install --no-audit --no-fund
```

- [ ] **Step 1: Write the failing tests**

In `src/model/schema.test.ts`, inside `describe("itemInputSchema", ...)`, after the test "caps the name at 80 and the description at 300":

```ts
	it("takes a plain source note up to 300 characters (item descriptions spec §3)", () => {
		const note = (sourceNote: string) => itemInputSchema.safeParse({ ...item, sourceNote }).success
		expect(note("Only one guide names this store so far.")).toBe(true)
		expect(note("x".repeat(300))).toBe(true)
		expect(note("x".repeat(301))).toBe(false)
		expect(note("See https://example.com for the list.")).toBe(false)
		expect(note("A <b>bold</b> note.")).toBe(false)
		expect(note("   ")).toBe(false)
	})
```

At the end of `src/model/seedBuild.test.ts`:

```ts
describe("source notes (item descriptions spec §3)", () => {
	it("carry from the group file onto the built item", () => {
		const input = validInput()
		const note = "Only one guide names this bird so far."
		pelican(input).sourceNote = note
		const built = buildSeed(input)
		expect(built.errors).toEqual([])
		expect(built.items.find((i) => i.id === pelican(input).id)?.sourceNote).toBe(note)
	})
})
```

In `src/model/seedDelivery.test.ts`, after the `describe("buildIndex (spec §10 index shape)", ...)` block:

```ts
describe("source notes stay off the tracker (item descriptions spec §3)", () => {
	it("leaves sourceNote out of the chunks and the index", () => {
		const noted = [
			item({
				id: "robberies/corner-store",
				category: "robberies",
				group: "convenience-stores",
				name: "Corner Store",
				description: "A corner store by the docks.",
				sourceNote: "Only one guide names this store so far.",
			}),
		]
		const chunks = buildChunks(noted)
		expect(chunks[0].body).toContain("A corner store by the docks.")
		expect(chunks[0].body).not.toContain("sourceNote")
		expect(chunks[0].body).not.toContain("Only one guide")
		const index = buildIndex(
			{
				categories: [{ id: "robberies" }],
				groups: [
					{ category: "robberies", id: "convenience-stores", order: 1, sets: [], counts: true },
				],
				items: noted,
			},
			chunks
		)
		expect(JSON.stringify(index)).not.toContain("Only one guide")
	})
})
```

- [ ] **Step 2: Run the tests to see which fail**

Run: `npx vitest run src/model/schema.test.ts src/model/seedBuild.test.ts src/model/seedDelivery.test.ts -t "source note"`
Expected: the schema test FAILS (`strictObject` refuses the unknown key, so the first `toBe(true)` fails) and the seedBuild test FAILS (the build reports `Unrecognized key: "sourceNote"`). The delivery test PASSES already: it pins today's allowlist (spec § 3, "A test pins that").

- [ ] **Step 3: Add the field**

In `src/model/limits.ts`, add a line to `TEXT` after `description: 300,`:

```ts
	sourceNote: 300,
```

In `src/model/schema.ts`, in `itemInputSchema`, after the `description` line:

```ts
	/** What the sources do or don't agree on (item descriptions spec §3). Shown only inside the
	 *  Dex card's folded Sources row, never on a card face or in the tracker. */
	sourceNote: text(TEXT.sourceNote).optional(),
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/model/schema.test.ts src/model/seedBuild.test.ts src/model/seedDelivery.test.ts`
Expected: PASS, every test in the three files.

- [ ] **Step 5: Commit**

```bash
git add src/model/limits.ts src/model/schema.ts src/model/schema.test.ts src/model/seedBuild.test.ts src/model/seedDelivery.test.ts
git commit -m "Add an optional sourceNote field to seed items, kept out of the tracker data"
```

### Task 2: The Dex card shows the note inside the Sources row

**Files:**
- Modify: `src/components/dex/DexCard.astro:104-107` (the `card-sources` row) and its `<style>` block
- Test: `src/test/dex-card.test.ts`

**Interfaces:**
- Consumes: `SeedItem.sourceNote?: string` from Task 1.
- Produces: markup `details.card-sources > div.source-note[data-nosnippet] > p[lang]`, followed by `ul.source-list`. Task 8's measure script queries exactly this.

- [ ] **Step 1: Write the failing tests**

In `src/test/dex-card.test.ts`, inside `describe("DexCard extras (spec §8.8)", ...)`, before "passes axe with every extra":

```ts
	it("puts the source note first in the folded Sources row, never on the card face (item descriptions spec §6)", async () => {
		const noted: SeedItem = {
			...base,
			description: "A two-door supercar.",
			sourceNote: "Only one guide names this car so far.",
		}
		const doc = await card(noted)
		const notes = doc.querySelectorAll(".source-note")
		expect(notes).toHaveLength(1)
		const note = notes[0]
		expect(flat(note)).toBe("Only one guide names this car so far.")
		// Google honors data-nosnippet on div, span and section only, so the wrapper is a div.
		expect(note.tagName).toBe("DIV")
		expect(note.querySelector(":scope > p")?.getAttribute("lang")).toBe("en")
		expect(note.closest("details.card-sources")).not.toBeNull()
		expect(note.nextElementSibling?.classList.contains("source-list")).toBe(true)
		expect(note.hasAttribute("data-nosnippet")).toBe(true)
		expect(flat(doc.querySelector("p.desc"))).toBe("A two-door supercar.")
		// The label counts sources only; the note adds nothing to it.
		expect(flat(doc.querySelector("details.card-sources summary"))).toBe("Sources (1)")
		expect((doc.querySelector("details.card-sources") as HTMLDetailsElement).open).toBe(false)
	})

	it("marks the note as English on nb and leaves it out when there is none", async () => {
		const noted: SeedItem = { ...base, sourceNote: "Only one guide names this car so far." }
		expect((await card(noted, "nb")).querySelector(".source-note > p")?.getAttribute("lang")).toBe("en")
		expect((await card(base)).querySelector(".source-note")).toBeNull()
	})

	// jsdom has no layout, so the rule is checked; Task 8 of the plan measures it at 320 px and 200 % text.
	it("lets a long word in the note wrap instead of pushing the card wider", () => {
		const css = readFileSync(new URL("../components/dex/DexCard.astro", import.meta.url), "utf8")
		const rule = css.match(/\.source-note p \{[^}]*\}/)?.[0] ?? ""
		expect(rule).toContain("overflow-wrap: anywhere")
		expect(rule).toContain("color: var(--text-muted)")
		expect(rule).not.toMatch(/font-size\s*:/)
	})
```

Then extend "passes axe with every extra" with a noted card:

```ts
	it("passes axe with every extra", async () => {
		expect(await axeViolations(page(await card(full)))).toEqual([])
		expect(await axeViolations(page(await card(standout)))).toEqual([])
		const noted: SeedItem = { ...full, sourceNote: "Only one guide names this car so far." }
		expect(await axeViolations(page(await card(noted)))).toEqual([])
	})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/test/dex-card.test.ts`
Expected: FAIL. The first test gets `toHaveLength(1)` on 0 elements, the nb test gets `null` for `lang`, and the CSS test finds no `.source-note` rule.

- [ ] **Step 3: Render the note and style it**

In `src/components/dex/DexCard.astro`, replace the Sources row:

```astro
		<CardRow class="card-sources" label={t("dex.sources", { count: item.sources.length })}>
			<BookIcon slot="icon" />
			{
				item.sourceNote && (
					<div class="source-note" data-nosnippet>
						<p lang={itemLang}>{item.sourceNote}</p>
					</div>
				)
			}
			<SourceList sources={item.sources} locale={locale} lang={itemLang} />
		</CardRow>
```

In the same file's `<style>` block, after the `.desc` rule:

```css
	/* Item descriptions spec §6: what the sources agree on, above the list. Muted body text at the
	   footer's 13 px (inherited), with no label of its own. It may break inside a long word, so a
	   300-character note fits a 320 px card at 200 % text. */
	.source-note p {
		margin: 0 0 var(--space-1);
		color: var(--text-muted);
		line-height: 1.5;
		overflow-wrap: anywhere;
	}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/test/dex-card.test.ts`
Expected: PASS, every test in the file.

- [ ] **Step 5: Commit**

```bash
git add src/components/dex/DexCard.astro src/test/dex-card.test.ts
git commit -m "Show an item's source note at the top of the Dex card's folded Sources row"
```

### Task 3: The gaps list check

**Files:**
- Modify: `src/model/seedBuild.ts:68-78` (`parseShipped`) and add `gapsListErrors` after `ciShippedErrors`
- Test: `src/model/seedBuild.test.ts`

**Interfaces:**
- Consumes: `parseShipped`, `duplicates` (both in `seedBuild.ts`).
- Produces:
  - `parseShipped(text: string, file = "shipped-ids.txt"): { ids: string[]; errors: string[] }`: errors now name `file`.
  - `export const GAPS_FILE = "missing-descriptions.txt"`
  - `export function gapsListErrors(text: string, items: readonly { id: string; retired?: boolean; description?: string }[]): string[]`

- [ ] **Step 1: Write the failing tests**

In `src/model/seedBuild.test.ts`, change the import line to:

```ts
import {
	buildSeed,
	ciShippedErrors,
	gapsListErrors,
	parseShipped,
	shippedIdErrors,
	sortKey,
} from "./seedBuild"
```

Inside `describe("parseShipped", ...)`, add:

```ts
	it("names the file it reads in its errors", () => {
		expect(parseShipped("Animals/A\n").errors).toEqual(['shipped-ids.txt: "Animals/A" is not an id'])
		expect(parseShipped("Animals/A\n", "missing-descriptions.txt").errors).toEqual([
			'missing-descriptions.txt: "Animals/A" is not an id',
		])
	})
```

After the `describe("ciShippedErrors", ...)` block:

```ts
describe("gapsListErrors (item descriptions spec §4)", () => {
	const items = [
		{ id: "animals/dodo", retired: true },
		{ id: "animals/gull" },
		{ id: "animals/heron", description: "A wading bird of the Leonida wetlands." },
		{ id: "animals/pelican" },
	]
	const list = "# Live items still waiting for a description.\nanimals/gull\nanimals/pelican\n"

	it("passes when the list names exactly the live items without a description", () => {
		expect(gapsListErrors(list, items)).toEqual([])
	})
	it("reads CRLF, a byte order mark and blank lines the same as LF", () => {
		expect(gapsListErrors("\uFEFF# gaps\r\nanimals/gull\r\n\r\nanimals/pelican\r\n", items)).toEqual(
			[]
		)
	})
	it("names a live item without a description that the list misses", () => {
		expect(gapsListErrors("animals/gull\n", items)).toEqual([
			"animals/pelican: no description; add it to missing-descriptions.txt or write one",
		])
	})
	it("names a listed item that has a description now (a stale id)", () => {
		expect(gapsListErrors("animals/gull\nanimals/heron\nanimals/pelican\n", items)).toEqual([
			"missing-descriptions.txt: animals/heron has a description now; take it off",
		])
	})
	it("names a retired item and an id that is not in the seed", () => {
		expect(
			gapsListErrors("animals/dodo\nanimals/gull\nanimals/pelican\nanimals/zebra\n", items)
		).toEqual([
			"missing-descriptions.txt: animals/dodo is retired; take it off",
			"missing-descriptions.txt: animals/zebra is not a seed item",
		])
	})
	it("names a duplicate id and an unsorted list", () => {
		expect(gapsListErrors("animals/pelican\nanimals/gull\nanimals/gull\n", items)).toEqual([
			"missing-descriptions.txt: animals/gull is listed twice",
			"missing-descriptions.txt: animals/gull is out of order; keep the list sorted",
		])
	})
	it("names a line that is not an id, with this file's name", () => {
		expect(gapsListErrors("Animals/Gull\nanimals/gull\nanimals/pelican\n", items)).toEqual([
			'missing-descriptions.txt: "Animals/Gull" is not an id',
		])
	})
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/model/seedBuild.test.ts -t "gapsListErrors|names the file"`
Expected: FAIL with `gapsListErrors is not a function`, and the parseShipped test fails on the second file name.

- [ ] **Step 3: Implement**

In `src/model/seedBuild.ts`, replace `parseShipped`:

```ts
/** A list of ids, one per line: shipped-ids.txt and missing-descriptions.txt share the format.
 *  `#` lines and blank lines are skipped; `trim` also drops a byte order mark. */
export function parseShipped(
	text: string,
	file = "shipped-ids.txt"
): { ids: string[]; errors: string[] } {
	const ids: string[] = []
	const errors: string[] = []
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim()
		if (line === "" || line.startsWith("#")) continue
		if (idSchema.safeParse(line).success) ids.push(line)
		else errors.push(`${file}: "${line}" is not an id`)
	}
	return { ids, errors }
}
```

After `ciShippedErrors`, add:

```ts
export const GAPS_FILE = "missing-descriptions.txt"

/** Item descriptions spec §4: the gaps list names exactly the live items without a description,
 *  once each, sorted by code point. Writing a description forces its id off in the same PR. */
export function gapsListErrors(
	text: string,
	items: readonly { id: string; retired?: boolean; description?: string }[]
): string[] {
	const { ids, errors } = parseShipped(text, GAPS_FILE)
	const byId = new Map(items.map((item) => [item.id, item]))
	const listed = new Set(ids)
	return [
		...errors,
		...duplicates(ids).map((id) => `${GAPS_FILE}: ${id} is listed twice`),
		...ids.flatMap((id, i) =>
			i > 0 && ids[i - 1] > id ? [`${GAPS_FILE}: ${id} is out of order; keep the list sorted`] : []
		),
		...ids.flatMap((id) => {
			const item = byId.get(id)
			if (item === undefined) return [`${GAPS_FILE}: ${id} is not a seed item`]
			if (item.retired) return [`${GAPS_FILE}: ${id} is retired; take it off`]
			if (item.description !== undefined)
				return [`${GAPS_FILE}: ${id} has a description now; take it off`]
			return []
		}),
		...items
			.filter((item) => !item.retired && item.description === undefined && !listed.has(item.id))
			.map((item) => `${item.id}: no description; add it to ${GAPS_FILE} or write one`),
	]
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/model/seedBuild.test.ts`
Expected: PASS, every test in the file (the old parseShipped and ciShippedErrors tests included).

- [ ] **Step 5: Commit**

```bash
git add src/model/seedBuild.ts src/model/seedBuild.test.ts
git commit -m "Add the gaps list check and let parseShipped name the file it reads"
```

### Task 4: The gaps list file (commit 1 of the list)

This is the spec's "commit 1" (§ 5, groundwork safety check): the list holds exactly the 2,465 live items that have no description on main. Write down this commit's hash; Task 8 needs it.

**Files:**
- Create: `src/seed/missing-descriptions.txt` (generated)
- Create (scratch, gitignored): `.superpowers/descriptions/list-gaps.mjs`
- Modify: `src/model/seed.test.ts:18` (import) and `:30-42` (stray-file test), plus a new test in `describe("shipped seed")`

**Interfaces:**
- Consumes: `gapsListErrors` from Task 3; `seedItems` from `./seed`.
- Produces: the file `src/seed/missing-descriptions.txt`, which Task 6 imports with `?raw`; `list-gaps.mjs`, which Task 7 and Part B re-run.

- [ ] **Step 1: Write the failing tests**

In `src/model/seed.test.ts`, add the import after the `nb` import line:

```ts
import gapsText from "../seed/missing-descriptions.txt?raw"
```

and change `import { type SeedGroup, sortKey } from "./seedBuild"` to:

```ts
import { gapsListErrors, type SeedGroup, sortKey } from "./seedBuild"
```

In the stray-file test, the expected names become:

```ts
		expect(names).toEqual([
			"categories",
			"categories.json",
			"facts.json",
			"missing-descriptions.txt",
			"rumours.json",
			"shipped-ids.txt",
		])
```

Inside `describe("shipped seed", ...)`, after "validates against the shipped allowlist (this is the CI gate)":

```ts
	it("lists exactly the live items still waiting for a description (item descriptions spec §4)", () => {
		expect(gapsListErrors(gapsText, seedItems)).toEqual([])
	})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/model/seed.test.ts`
Expected: FAIL. The file fails to load (Vite cannot resolve `../seed/missing-descriptions.txt?raw`).

- [ ] **Step 3: Write the generator and run it**

Create `.superpowers/descriptions/list-gaps.mjs` with the Write tool:

```js
// Scratch for the item descriptions work (spec §4). Writes src/seed/missing-descriptions.txt from
// the seed: every live item without a description, sorted by code point. Run from the repo root:
// node .superpowers/descriptions/list-gaps.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs"

const root = "src/seed/categories"
const ids = []
for (const category of readdirSync(root))
	for (const file of readdirSync(`${root}/${category}`))
		for (const item of JSON.parse(readFileSync(`${root}/${category}/${file}`, "utf8")).items)
			if (!item.retired && item.description === undefined) ids.push(item.id)
ids.sort()
const header = [
	"# Live items still waiting for a description, one id per line, sorted (item descriptions spec §4).",
	"# Writing a description takes its id off. An item that shipped with one can never join (§5).",
]
writeFileSync("src/seed/missing-descriptions.txt", `${[...header, ...ids].join("\n")}\n`)
console.log(`${ids.length} ids`)
```

Run: `node .superpowers/descriptions/list-gaps.mjs`
Expected output: `2465 ids`. Any other number means main changed since 18.12: recount with the spec's § 2 method, and note the new number in the PR body.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/model/seed.test.ts`
Expected: PASS, every test in the file.

- [ ] **Step 5: Commit, and note the hash**

```bash
git add src/seed/missing-descriptions.txt src/model/seed.test.ts
git commit -m "List the 2,465 live items that have no description yet in missing-descriptions.txt"
# (use the number list-gaps.mjs printed, if it differs)
git rev-parse HEAD
```

Save the printed hash as COMMIT_1 (Task 8, Step 1).

### Task 5: The ratchet function

**Files:**
- Modify: `src/model/seedBuild.ts` (add `ciGapsErrors` after `gapsListErrors`)
- Test: `src/model/seedBuild.test.ts`

**Interfaces:**
- Consumes: `parseShipped`, `GAPS_FILE` from Task 3.
- Produces: `export function ciGapsErrors(mainGaps: string, headGaps: string, mainShipped: string, headSeed: readonly { id: string; replaces?: string[] }[]): string[]`. All three texts are raw file contents. Empty `mainGaps` does NOT skip; the caller (Task 6) owns the one skip.

- [ ] **Step 1: Write the failing tests**

Add `ciGapsErrors` to the import list at the top of `src/model/seedBuild.test.ts` (keep it alphabetical: after `buildSeed`). Then add after the `gapsListErrors` block:

```ts
describe("ciGapsErrors (item descriptions spec §5)", () => {
	const mainShipped = "# ids\nanimals/gull\nanimals/heron\nanimals/pelican\n"
	const mainGaps = "# gaps\nanimals/gull\n"
	const seed = [
		{ id: "animals/egret" },
		{ id: "animals/gull" },
		{ id: "animals/heron" },
		{ id: "animals/pelican" },
	]

	it("lets a new item join the list", () => {
		expect(ciGapsErrors(mainGaps, "animals/egret\nanimals/gull\n", mainShipped, seed)).toEqual([])
	})
	it("stops a shipped item with a description from joining", () => {
		expect(ciGapsErrors(mainGaps, "animals/gull\nanimals/heron\n", mainShipped, seed)).toEqual([
			"animals/heron: shipped with a description, so it can't join missing-descriptions.txt; keep its description",
		])
	})
	it("lets an id leave the list", () => {
		expect(ciGapsErrors(mainGaps, "# gaps\n", mainShipped, seed)).toEqual([])
	})
	it("stops a new item that replaces a shipped id with a description", () => {
		const renamed = [...seed, { id: "animals/great-heron", replaces: ["animals/heron"] }]
		expect(
			ciGapsErrors(mainGaps, "animals/great-heron\nanimals/gull\n", mainShipped, renamed)
		).toEqual([
			"animals/great-heron: replaces animals/heron, which shipped off missing-descriptions.txt; write a description for animals/great-heron (this also fires when animals/heron was retired without one)",
		])
	})
	it("lets a new item replace an id that was on main's list", () => {
		const renamed = [...seed, { id: "animals/laughing-gull", replaces: ["animals/gull"] }]
		expect(ciGapsErrors(mainGaps, "animals/laughing-gull\n", mainShipped, renamed)).toEqual([])
	})
	it("still holds when main's list has no ids left", () => {
		expect(ciGapsErrors("# gaps\n", "animals/heron\n", mainShipped, seed)).toEqual([
			"animals/heron: shipped with a description, so it can't join missing-descriptions.txt; keep its description",
		])
	})
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/model/seedBuild.test.ts -t ciGapsErrors`
Expected: FAIL with `ciGapsErrors is not a function`.

- [ ] **Step 3: Implement**

In `src/model/seedBuild.ts`, after `gapsListErrors`:

```ts
/** Item descriptions spec §5, the ratchet: an id that joins the gaps list (on this branch's list,
 *  not on main's) must not be on main's shipped-ids.txt, or a shipped item would be losing its
 *  description. A joining item that replaces a shipped id that was off main's list fails too, so
 *  retiring a described item and adding its twin without one can't get past. Unlike
 *  ciShippedErrors, empty main text does not skip: the workflow passes GAPS_FILE_ADDED for the
 *  one PR that adds the file, and the caller skips on that flag alone. */
export function ciGapsErrors(
	mainGaps: string,
	headGaps: string,
	mainShipped: string,
	headSeed: readonly { id: string; replaces?: string[] }[]
): string[] {
	const onMainList = new Set(parseShipped(mainGaps, GAPS_FILE).ids)
	const shipped = new Set(parseShipped(mainShipped).ids)
	const replaces = new Map(headSeed.map((item) => [item.id, item.replaces ?? []]))
	return parseShipped(headGaps, GAPS_FILE)
		.ids.filter((id) => !onMainList.has(id))
		.flatMap((id) => {
			if (shipped.has(id))
				return [
					`${id}: shipped with a description, so it can't join ${GAPS_FILE}; keep its description`,
				]
			return (replaces.get(id) ?? [])
				.filter((old) => shipped.has(old) && !onMainList.has(old))
				.map(
					(old) =>
						`${id}: replaces ${old}, which shipped off ${GAPS_FILE}; write a description for ${id} (this also fires when ${old} was retired without one)`
				)
		})
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/model/seedBuild.test.ts`
Expected: PASS, every test in the file.

- [ ] **Step 5: Commit**

```bash
git add src/model/seedBuild.ts src/model/seedBuild.test.ts
git commit -m "Add the ratchet that stops a shipped item from losing its description"
```

### Task 6: The ratchet in CI

**Files:**
- Modify: `.github/workflows/ci.yml:139-152` (the `shipped-ids` job's two steps)
- Modify: `src/model/shippedIds.ci.test.ts`
- Test: `src/test/public-files.test.ts` (new test after "runs Ward's CI job, ci.yml and the deploy on one Node major")

**Interfaces:**
- Consumes: `ciGapsErrors` from Task 5; `src/seed/missing-descriptions.txt` from Task 4.
- Produces: env contract for the CI test: `MAIN_SHIPPED_IDS` (path), `MAIN_GAPS` (path, required whenever `MAIN_SHIPPED_IDS` is set), `GAPS_FILE_ADDED=1` (only in the PR that adds the file).

- [ ] **Step 1: Write the failing workflow test**

In `src/test/public-files.test.ts`, after the "one Node major" test:

```ts
	it("feeds main's gaps list to the shipped-ids check, and only an added file skips the ratchet", () => {
		const workflow = read(".github/workflows/ci.yml").replace(/\r\n/g, "\n")
		const job = workflow.slice(workflow.indexOf("\n  shipped-ids:\n"))
		expect(job).toContain(
			'git show origin/main:src/seed/missing-descriptions.txt > "$RUNNER_TEMP/main-gaps.txt"'
		)
		// biome-ignore lint/suspicious/noTemplateCurlyInString: a literal GitHub Actions expression
		expect(job).toContain("MAIN_GAPS: ${{ runner.temp }}/main-gaps.txt")
		// The flag is set in one place: the branch where this PR adds the file.
		const added = job.slice(job.indexOf("grep -qxF src/seed/missing-descriptions.txt"))
		expect(added.split("\n          else\n")[0]).toContain(
			'echo "GAPS_FILE_ADDED=1" >> "$GITHUB_ENV"'
		)
		expect(job.match(/GAPS_FILE_ADDED=1/g)).toHaveLength(1)
	})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/test/public-files.test.ts -t "gaps list"`
Expected: FAIL on the first `toContain`.

- [ ] **Step 3: Change the workflow**

In `.github/workflows/ci.yml`, replace the `shipped-ids` job's "Read main's list" and "Check" steps with:

```yaml
      - name: Read main's lists
        # Never fails open. An empty list ("no list yet") only when this branch adds the file;
        # a missing origin/main or any other read error fails the job. GAPS_FILE_ADDED is the
        # only thing that skips the descriptions ratchet (item descriptions spec §5).
        run: |
          git rev-parse --verify origin/main
          if git diff --diff-filter=A --name-only origin/main...HEAD | grep -qxF src/seed/shipped-ids.txt; then
            : > "$RUNNER_TEMP/main-ids.txt"
          else
            git show origin/main:src/seed/shipped-ids.txt > "$RUNNER_TEMP/main-ids.txt"
          fi
          if git diff --diff-filter=A --name-only origin/main...HEAD | grep -qxF src/seed/missing-descriptions.txt; then
            : > "$RUNNER_TEMP/main-gaps.txt"
            echo "GAPS_FILE_ADDED=1" >> "$GITHUB_ENV"
          else
            git show origin/main:src/seed/missing-descriptions.txt > "$RUNNER_TEMP/main-gaps.txt"
          fi
      - name: Check
        env:
          MAIN_SHIPPED_IDS: ${{ runner.temp }}/main-ids.txt
          MAIN_GAPS: ${{ runner.temp }}/main-gaps.txt
        run: npx vitest run src/model/shippedIds.ci.test.ts
```

Also update the job's top comment to:

```yaml
    # Category model spec §6: an id on main is never dropped from shipped-ids.txt, and a new id
    # starts with its folder's category. Item descriptions spec §5: a shipped item never joins
    # missing-descriptions.txt. A required check from the PR after the one that adds it.
```

- [ ] **Step 4: Change the CI test**

Replace `src/model/shippedIds.ci.test.ts` with:

```ts
// Runs only in the CI job that sets MAIN_SHIPPED_IDS (ci.yml, shipped-ids). Locally it is skipped.
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import headGaps from "../seed/missing-descriptions.txt?raw"
import headText from "../seed/shipped-ids.txt?raw"
import { seedItems } from "./seed"
import { ciGapsErrors, ciShippedErrors } from "./seedBuild"

const mainPath = process.env.MAIN_SHIPPED_IDS
const gapsPath = process.env.MAIN_GAPS

describe.skipIf(!mainPath)("shipped ids against main", () => {
	it("drops no id that is on main, and every new id starts with its category", () => {
		const mainText = readFileSync(mainPath ?? "", "utf8")
		expect(ciShippedErrors(mainText, headText, seedItems)).toEqual([])
	})

	it("lets no shipped item lose its description (item descriptions spec §5)", () => {
		// Fails, never skips, when the workflow forgets main's list.
		expect(gapsPath, "MAIN_GAPS must be set next to MAIN_SHIPPED_IDS").toBeTruthy()
		// The one PR that adds the list: its ids join once. Nothing else skips the rule.
		if (process.env.GAPS_FILE_ADDED === "1") return
		const mainShipped = readFileSync(mainPath ?? "", "utf8")
		const mainGaps = readFileSync(gapsPath ?? "", "utf8")
		expect(ciGapsErrors(mainGaps, headGaps, mainShipped, seedItems)).toEqual([])
	})
})
```

- [ ] **Step 5: Run the tests, the CI way included**

Run: `npx vitest run src/test/public-files.test.ts src/model/shippedIds.ci.test.ts`
Expected: PASS; the CI file reports its describe as skipped (no env).

Then simulate the CI job in Git Bash, three ways:

```bash
git show origin/main:src/seed/shipped-ids.txt > .superpowers/descriptions/main-ids.txt
printf '# empty\n' > .superpowers/descriptions/main-gaps.txt
# 1. The groundwork PR itself: passes.
MAIN_SHIPPED_IDS=.superpowers/descriptions/main-ids.txt MAIN_GAPS=.superpowers/descriptions/main-gaps.txt GAPS_FILE_ADDED=1 npx vitest run src/model/shippedIds.ci.test.ts
# 2. Without the flag, every shipped id on the list fails the ratchet: expect FAIL naming shipped ids.
MAIN_SHIPPED_IDS=.superpowers/descriptions/main-ids.txt MAIN_GAPS=.superpowers/descriptions/main-gaps.txt npx vitest run src/model/shippedIds.ci.test.ts
# 3. MAIN_GAPS missing: expect FAIL with "MAIN_GAPS must be set next to MAIN_SHIPPED_IDS".
MAIN_SHIPPED_IDS=.superpowers/descriptions/main-ids.txt npx vitest run src/model/shippedIds.ci.test.ts
```

Expected: run 1 PASS. Run 2 FAILS: with an empty main list every listed id "joins", and every one of them is on main's `shipped-ids.txt`, so each gets "shipped with a description, so it can't join". That shows the rule bites and only the flag skips it. Run 3 FAILS with the MAIN_GAPS message. Record the three outcomes for the PR body.

- [ ] **Step 6: Commit**

```bash
git add .github/workflows/ci.yml src/model/shippedIds.ci.test.ts src/test/public-files.test.ts
git commit -m "Run the descriptions ratchet in the shipped-ids job against main's gaps list"
```

### Task 7: The hand sort and the note migration (commit 2 of the list)

The keyword match from 18.12 finds 252 candidate descriptions with only 37 distinct texts (most robbery and gang notes share one sentence), so I rule once per distinct text on a local review page. No candidate sits in a spoiler group; the script still skips spoiler items and reports how many it skipped.

**Files:**
- Create (scratch): `.superpowers/descriptions/candidates.mjs`, `candidates.json`, `review.mjs`, `review.html`, `rulings.txt`, `apply.mjs`
- Modify: `src/seed/categories/**/*.json` (only the ruled items)
- Modify: `src/seed/missing-descriptions.txt` (regenerated)

**Interfaces:**
- Consumes: `list-gaps.mjs` from Task 4; `sourceNote` from Task 1.
- Produces: seed items whose old `description` now sits in `sourceNote` (move), or a shorter `description` plus a `sourceNote` (split). Every moved id is on the gaps list.

- [ ] **Step 1: List the candidates**

Create `.superpowers/descriptions/candidates.mjs` with the Write tool:

```js
// Scratch for the item descriptions groundwork (spec §3). Lists every live description that may be
// a source note, grouped by text, into candidates.json. Run from the repo root:
// node .superpowers/descriptions/candidates.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs"

const NOTE =
	/\b(guide|guides|source|sources|so far|unconfirmed|not confirmed|named by|names (this|it)|lists? (this|it)|only one|one page|pages? (agree|disagree)|reported|listed)\b/i
const MAYBE =
	/\b(may|might|once the game|PowerPyx|MetaForge|GTABase|IGN|wiki|calls? (it|this)|spelled|spelling|named|trailer|appears|unknown|not yet|confirm\w*)\b/i
const root = "src/seed/categories"
const byText = new Map()
let spoilerSkipped = 0
for (const category of readdirSync(root))
	for (const file of readdirSync(`${root}/${category}`)) {
		const group = JSON.parse(readFileSync(`${root}/${category}/${file}`, "utf8"))
		for (const item of group.items) {
			if (item.retired || !item.description) continue
			const strength = NOTE.test(item.description)
				? "note"
				: MAYBE.test(item.description)
					? "maybe"
					: null
			if (!strength) continue
			if (group.spoiler || item.spoiler) {
				spoilerSkipped++
				continue
			}
			const entry = byText.get(item.description) ?? {
				text: item.description,
				strength,
				ids: [],
				categories: {},
				proposal: null,
			}
			entry.ids.push(item.id)
			entry.categories[category] = (entry.categories[category] ?? 0) + 1
			byText.set(item.description, entry)
		}
	}
const list = [...byText.values()].sort((a, b) =>
	a.strength === b.strength ? b.ids.length - a.ids.length : a.strength === "note" ? -1 : 1
)
writeFileSync(new URL("candidates.json", import.meta.url), `${JSON.stringify(list, null, "\t")}\n`)
for (const strength of ["note", "maybe"]) {
	const entries = list.filter((e) => e.strength === strength)
	console.log(`${strength}: ${entries.length} texts on ${entries.reduce((n, e) => n + e.ids.length, 0)} items`)
}
console.log(`spoiler items skipped: ${spoilerSkipped}`)
```

Run: `node .superpowers/descriptions/candidates.mjs`
Expected: `note: 37 texts on 252 items`, a `maybe` line, and `spoiler items skipped: 0`. If the spoiler count is above 0, those items get the same sort from a subagent that reports rulings and ids only, never the text. The main thread never reads spoiler text.

- [ ] **Step 2: Propose a ruling for every text**

Read `candidates.json` and set each entry's `proposal` by hand, using spec § 1 and § 7:
- `{ "ruling": "move" }`: the text only says what the sources do (for example "Only one guide names this store so far.", "The guides call this tier Master.").
- `{ "ruling": "keep" }`: the text describes the item (a `maybe` match is often this).
- `{ "ruling": "split", "description": "...", "sourceNote": "..." }`: the text does both. Example: "A Vice City flea market known for its bootleg brands, named by Rockstar on its Vice City postcard." becomes description "A Vice City flea market known for its bootleg brands." and note "Named by Rockstar on its Vice City postcard." A split keeps every fact and adds none; both parts pass `text()` (no URL, no markup, 300 max).

- [ ] **Step 3: Build the review page**

Create `.superpowers/descriptions/review.mjs` with the Write tool:

```js
// Scratch: turns candidates.json into one review page for my hand sort (spec §3). Run from the
// repo root: node .superpowers/descriptions/review.mjs [--open]
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const here = (name) => new URL(name, import.meta.url)
// Each card is keyed by a hash of its text, so a reordered candidates.json or old saved picks can
// never land on the wrong text: apply.mjs refuses a hash that does not match.
const hash = (text) => createHash("sha1").update(text).digest("hex").slice(0, 8)
const cards = JSON.parse(readFileSync(here("candidates.json"), "utf8")).map((c) => ({ ...c, key: hash(c.text) }))
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const CHOICES = {
	move: ["Move to source note", "Leaves the card face. The item joins the gaps list until January."],
	keep: ["Keep as description", "Stays on the card as it is."],
	split: ["Split", "The first part stays on the card; the second becomes the note."],
}
const articles = cards
	.map((card, n) => {
		const proposal = card.proposal?.ruling ?? "keep"
		const options = Object.entries(CHOICES)
			.filter(([value]) => value !== "split" || proposal === "split")
			.map(
				([value, [label, hint]]) =>
					`<label class="choice"><input type="radio" name="c${card.key}" value="${value}"${value === proposal ? " checked" : ""}><span><b>${label}</b>${value === proposal ? " (my proposal)" : ""}<small>${hint}</small></span></label>`
			)
			.join("")
		const split =
			proposal === "split"
				? `<dl><dt>Description</dt><dd>${esc(card.proposal.description)}</dd><dt>Source note</dt><dd>${esc(card.proposal.sourceNote)}</dd></dl>`
				: ""
		const where = Object.entries(card.categories)
			.map(([category, count]) => `${category} ${count}`)
			.join(", ")
		return `<article><h2>Card ${n}</h2><dl><dt>Text</dt><dd>${esc(card.text)}</dd><dt>Used by</dt><dd>${card.ids.length} items (${esc(where)})</dd><dt>Example id</dt><dd><code>${esc(card.ids[0])}</code></dd></dl>${split}<fieldset><legend>Your ruling</legend>${options}</fieldset><label class="note">Note<textarea name="n${card.key}" rows="2"></textarea></label></article>`
	})
	.join("\n")
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Source note hand sort</title><style>
:root{color-scheme:dark;--bg:#0e0e12;--card:#17171d;--line:#2a2a33;--muted:#a3a3b2;--text:#ececf1;--accent:#ff5fa2}
body{margin:0;padding:16px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
main{display:grid;gap:16px;grid-template-columns:1fr}
@media (min-width:768px){main{grid-template-columns:repeat(2,1fr)}}
@media (min-width:1280px){main{grid-template-columns:repeat(3,1fr)}}
@media (min-width:1920px){main{grid-template-columns:repeat(4,1fr)}}
article{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;min-width:0}
h2{margin:0 0 8px;font-size:1.0625rem}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;margin:0 0 12px}
dt{color:var(--muted);font-size:.8125rem;font-weight:600}dd{margin:0;overflow-wrap:anywhere}
fieldset{border:0;padding:0;margin:0}legend{color:var(--muted);font-size:.8125rem;font-weight:600}
.choice{display:flex;gap:8px;align-items:flex-start;min-height:44px;padding-block:6px;cursor:pointer}
.choice input{width:20px;height:20px;margin-top:2px}.choice small{display:block;color:var(--muted)}
.note{display:block;color:var(--muted);font-size:.8125rem;font-weight:600;margin-top:8px}
textarea{display:block;width:100%;box-sizing:border-box;margin-top:4px;background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit}
footer{margin-top:24px}pre{white-space:pre-wrap;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
button{min-height:44px;padding:0 16px;border-radius:8px;border:0;background:var(--accent);color:#000;font:inherit;font-weight:600;cursor:pointer}
</style><h1>Source note hand sort (${cards.length} texts)</h1><main>${articles}</main><footer><h2>Summary</h2><pre id="summary"></pre><button id="copy" type="button">Copy summary</button><p id="copied" role="status"></p></footer><script>
const KEY = "rookdex-source-note-sort"
const saved = JSON.parse(localStorage.getItem(KEY) || "{}")
for (const [name, value] of Object.entries(saved)) {
	if (name[0] === "c") { const el = document.querySelector('[name="' + name + '"][value="' + value + '"]'); if (el) el.checked = true }
	else { const el = document.querySelector('[name="' + name + '"]'); if (el) el.value = value }
}
function update() {
	const state = {}
	document.querySelectorAll("input:checked, textarea").forEach((el) => { if (el.value) state[el.name] = el.value })
	localStorage.setItem(KEY, JSON.stringify(state))
	document.getElementById("summary").textContent = ${JSON.stringify(cards.map((c, n) => [n, c.key]))}
		.map(([n, k]) => n + " " + k + ": " + (state["c" + k] || "?") + (state["n" + k] ? " | " + state["n" + k].replace(/\\s+/g, " ") : ""))
		.join("\\n")
}
document.addEventListener("input", update)
update()
document.getElementById("copy").addEventListener("click", () => navigator.clipboard.writeText(document.getElementById("summary").textContent).then(() => { document.getElementById("copied").textContent = "Summary copied" }))
</script></html>`
writeFileSync(here("review.html"), page)
console.log(`review.html: ${cards.length} cards`)
if (process.argv.includes("--open")) execFileSync("cmd", ["/c", "start", "", fileURLToPath(here("review.html"))])
```

Run: `node .superpowers/descriptions/review.mjs`
Then check the layout before showing it to me (one batched round):

```bash
npx playwright screenshot --viewport-size=320,900 --full-page "file:///$(pwd -W)/.superpowers/descriptions/review.html" .superpowers/descriptions/review-320.png
npx playwright screenshot --viewport-size=1920,1080 --full-page "file:///$(pwd -W)/.superpowers/descriptions/review.html" .superpowers/descriptions/review-1920.png
```

Read both PNGs. Expected: 1 column at 320 with no sideways scroll, 4 columns at 1920, radio rows at least 44 px, labels set apart from values. Fix and re-check at most once.

- [ ] **Step 4: Hand the page to me**

Run: `node .superpowers/descriptions/review.mjs --open`
Send me, with `send_to_user`: what the three choices do, that my picks save in the browser, and that I paste the copied summary back into the chat. Wait for my summary.

- [ ] **Step 5: Save my rulings and read my notes**

Write my pasted summary to `.superpowers/descriptions/rulings.txt` exactly as pasted. Read each note against its pick. Where a note changes the ruling (for example "keep" with a note asking for a shorter text), tell me what you read and wait for my yes before applying.

- [ ] **Step 6: Apply the rulings**

Create `.superpowers/descriptions/apply.mjs` with the Write tool:

```js
// Scratch: applies my hand-sort rulings to the seed (spec §3). rulings.txt holds the review page's
// copied summary, one "n hash: move|keep|split" line per card. Run from the repo root:
// node .superpowers/descriptions/apply.mjs && npx biome format --write src/seed/categories
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"

const here = (name) => new URL(name, import.meta.url)
const hash = (text) => createHash("sha1").update(text).digest("hex").slice(0, 8)
const cards = JSON.parse(readFileSync(here("candidates.json"), "utf8"))
const rulings = new Map()
for (const m of readFileSync(here("rulings.txt"), "utf8").matchAll(/^(\d+) ([0-9a-f]{8}): (move|keep|split)\b/gm)) {
	const n = Number(m[1])
	if (cards[n] === undefined || hash(cards[n].text) !== m[2])
		throw new Error(`card ${n}: its text changed since the page was built; rebuild the page and rule again`)
	rulings.set(n, m[3])
}
const unruled = cards.map((_, n) => n).filter((n) => !rulings.has(n))
if (unruled.length > 0) throw new Error(`no ruling for card ${unruled.join(", ")}`)
const plan = new Map()
cards.forEach((card, n) => {
	const ruling = rulings.get(n)
	if (ruling === "split" && card.proposal?.ruling !== "split")
		throw new Error(`card ${n}: split has no proposed text`)
	for (const id of card.ids) plan.set(id, ruling === "split" ? card.proposal : { ruling })
})

/** The item's keys in their order, with `description` swapped for the new field or fields. */
function rewrite(item, change) {
	const out = {}
	for (const [key, value] of Object.entries(item)) {
		if (key !== "description") out[key] = value
		else if (change.ruling === "move") out.sourceNote = value
		else {
			out.description = change.description
			out.sourceNote = change.sourceNote
		}
	}
	return out
}

const root = "src/seed/categories"
const done = { move: {}, split: {} }
for (const category of readdirSync(root))
	for (const file of readdirSync(`${root}/${category}`)) {
		const path = `${root}/${category}/${file}`
		const group = JSON.parse(readFileSync(path, "utf8"))
		let changed = false
		group.items = group.items.map((item) => {
			const change = plan.get(item.id)
			if (!change || change.ruling === "keep") return item
			changed = true
			done[change.ruling][category] = (done[change.ruling][category] ?? 0) + 1
			return rewrite(item, change)
		})
		if (changed) writeFileSync(path, `${JSON.stringify(group, null, "\t")}\n`)
	}
console.log("moved:", done.move)
console.log("split:", done.split)
```

Run:

```bash
node .superpowers/descriptions/apply.mjs
npx biome format --write src/seed/categories
node .superpowers/descriptions/list-gaps.mjs
git diff --stat
```

Expected: the moved and split counts per category; `list-gaps.mjs` prints 2,465 plus the moved count (splits keep a description, so they do not join). The diff touches only seed group files and the list. (A dry run on 18.12 confirmed all 69 seed files survive `JSON.stringify` plus `biome format` byte for byte, so the diff shows only real changes.) Read the full `git diff src/seed/categories` and confirm every changed line is a `description` turned into `sourceNote`, or a split pair.

- [ ] **Step 7: Run the seed tests**

Run: `npx vitest run src/model/seed.test.ts src/model/seedBuild.test.ts src/model/seedDelivery.test.ts`
Expected: PASS. A failure in "lists exactly the live items still waiting" means the list was not regenerated.

- [ ] **Step 8: Commit**

```bash
git add src/seed/categories src/seed/missing-descriptions.txt
git commit -m "Move the source notes out of description into sourceNote after my hand sort"
```

### Task 8: Safety check, measuring, gates and the PR

**Files:**
- Create (scratch): `.superpowers/descriptions/check-moves.mjs`, `measure.mjs`
- No tracked file changes unless a check finds a defect.

**Interfaces:**
- Consumes: COMMIT_1 from Task 4; the markup from Task 2; the rulings from Task 7.
- Produces: the PR, with the numbers its body needs.

- [ ] **Step 1: Run the groundwork safety check (spec §5)**

Create `.superpowers/descriptions/check-moves.mjs` with the Write tool:

```js
// Scratch (item descriptions spec §5, groundwork safety check). Every id that joined the gaps list
// after commit 1 must hold its old description, unchanged, as its sourceNote: so no real
// description was deleted by mistake. Run from the repo root after committing Task 7:
// node .superpowers/descriptions/check-moves.mjs <commit-1-sha>
import { execFileSync } from "node:child_process"

const base = process.argv[2]
if (!base) throw new Error("pass the sha of the commit that added missing-descriptions.txt")
const git = (...args) =>
	execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
const lines = (text) =>
	text
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l && !l.startsWith("#"))
function seedAt(rev) {
	const items = new Map()
	for (const path of lines(git("ls-tree", "-r", "--name-only", rev, "src/seed/categories")))
		for (const item of JSON.parse(git("show", `${rev}:${path}`)).items)
			items.set(item.id, { ...item, category: path.split("/")[3] })
	return items
}
const before = seedAt(base)
const after = seedAt("HEAD")
const listBefore = new Set(lines(git("show", `${base}:src/seed/missing-descriptions.txt`)))
const added = lines(git("show", "HEAD:src/seed/missing-descriptions.txt")).filter(
	(id) => !listBefore.has(id)
)
const addedSet = new Set(added)
const failures = []
const moved = {}
const split = {}
for (const id of added) {
	const old = before.get(id)
	const now = after.get(id)
	const pure =
		old?.description !== undefined && now?.description === undefined && now?.sourceNote === old.description
	if (pure) moved[now.category] = (moved[now.category] ?? 0) + 1
	else failures.push(`${id}: joined the list but its sourceNote is not its old description`)
}
for (const [id, now] of after) {
	if (now.sourceNote === undefined || addedSet.has(id)) continue
	const old = before.get(id)
	if (old?.description === undefined || now.description === undefined)
		failures.push(`${id}: has a sourceNote but is neither a move nor a split`)
	else split[now.category] = (split[now.category] ?? 0) + 1
}
console.log(`Joined the list after commit 1: ${added.length}`)
console.log("Moved to sourceNote, per category:", moved)
console.log("Split into description and sourceNote, per category:", split)
console.log(failures.length > 0 ? failures.join("\n") : "Every joined id holds its old description as its sourceNote.")
process.exitCode = failures.length > 0 ? 1 : 0
```

Run: `node .superpowers/descriptions/check-moves.mjs <COMMIT_1>`
Expected: exit 0 and the last line "Every joined id holds its old description as its sourceNote." Copy the full output into the PR body. Any failure line is a defect: fix the seed, amend nothing, add a fix commit, re-run.

- [ ] **Step 2: Measure the Dex card with a 300-character note**

Give one item a temporary 300-character note with a long unbroken word (never committed):

```bash
node -e '
const fs = require("fs")
const path = "src/seed/categories/robberies/convenience-stores.json"
const group = JSON.parse(fs.readFileSync(path, "utf8"))
const note = ("Two guides disagree on this store: one lists it as Xero Food Mart, the other as XeroGasStationAndConvenienceMartSouthwindBranch. The game has not shown its name yet, so it may change once a menu or a map label settles it. Until then the tracker keeps the shorter name that both guides ").padEnd(300, "x").slice(0, 300)
group.items[0].sourceNote = note
fs.writeFileSync(path, JSON.stringify(group, null, "\t") + "\n")
console.log(group.items[0].id, note.length)
'
npm run build
npx astro preview --port 4399
```

Run the preview with `run_in_background: true`. Expected first output line: `robberies/xero-food-mart-southwind 300`.

Create `.superpowers/descriptions/measure.mjs` with the Write tool:

```js
// Scratch (item descriptions spec §10): measures the Dex card's source note on the preview build
// at six widths and at 100 % and 200 % text, with the Sources row closed and open. Start the
// preview first (npx astro preview --port 4399). Run from the repo root:
// node .superpowers/descriptions/measure.mjs /en/dex/robberies/ robberies/xero-food-mart-southwind
import { chromium } from "@playwright/test"

const [path, id] = process.argv.slice(2)
const browser = await chromium.launch()
const page = await browser.newPage()
const cdp = await page.context().newCDPSession(page)
const rows = []
for (const big of [false, true]) {
	await cdp.send("Page.setFontSizes", { fontSizes: { standard: big ? 32 : 16, fixed: big ? 26 : 13 } })
	for (const width of [320, 768, 1024, 1280, 1600, 1920]) {
		await page.setViewportSize({ width, height: 900 })
		await page.goto(`http://localhost:4399${path}`, { waitUntil: "networkidle" })
		const result = await page.evaluate(async (itemId) => {
			const card = document.getElementById(itemId)
			const row = card.querySelector("details.card-sources")
			const note = row.querySelector(":scope > div.source-note")
			// A closed <details> hides its content with content-visibility, which checkVisibility sees.
			const hiddenWhenClosed = !note.checkVisibility()
			row.open = true
			await new Promise(requestAnimationFrame)
			const c = card.getBoundingClientRect()
			const n = note.getBoundingClientRect()
			return {
				hiddenWhenClosed,
				firstInRow: note.nextElementSibling?.matches("ul.source-list") ?? false,
				insideCard: n.left >= c.left && n.right <= c.right,
				// A word that overflows widens scrollWidth, never the box itself.
				noOverflow: note.scrollWidth <= note.clientWidth && card.scrollWidth <= card.clientWidth,
				sidewaysScroll: document.documentElement.scrollWidth > innerWidth,
				fontSize: getComputedStyle(note).fontSize,
				summary: row.querySelector("summary").textContent.replace(/\s+/g, " ").trim(),
			}
		}, id)
		rows.push({ width, text: big ? "200%" : "100%", ...result })
		await page
			.locator(`[id="${id}"]`)
			.screenshot({ path: `.superpowers/descriptions/note-${width}-${big ? 200 : 100}.png` })
	}
}
console.table(rows)
await browser.close()
```

Run: `node .superpowers/descriptions/measure.mjs /en/dex/robberies/ robberies/xero-food-mart-southwind`
Expected, all 12 rows: `hiddenWhenClosed: true`, `firstInRow: true`, `insideCard: true`, `noOverflow: true`, `sidewaysScroll: false`, `fontSize` 13px at 100 % and 26px at 200 %, `summary` "Sources (n)" with no extra count. Read the 320 and 1920 screenshots at both text sizes: the note reads as muted body text above the list, set apart from the source titles. One fix round at most; anything still off goes to me with the screenshots. Prove the check can fail once: remove `overflow-wrap: anywhere` locally, rebuild, and the 320 px / 200 % row must show `noOverflow: false`; then restore it.

Then stop the preview by its task id and restore the seed file:

```bash
git checkout -- src/seed/categories/robberies/convenience-stores.json
git status -sb
```

Expected: a clean tree.

- [ ] **Step 3: Run every local gate**

```bash
npm run lint
npm run check
npm test
npm run build
```

Expected: all four pass. `npm test` reports `shippedIds.ci.test.ts` as skipped (no env), which is right.

- [ ] **Step 4: Review gate**

Run `/code-review xhigh` on the branch diff (the PR touches `.github/workflows/ci.yml`). A bug or security finding blocks the PR until fixed or shown to be a false positive. Then `git status -sb` to confirm the branch is still checked out.

- [ ] **Step 5: Push and open the PR**

```bash
git push -u origin feat/item-descriptions-groundwork
```

Write the body to a unique temp file and open the PR with it. The body, first person:

```markdown
Groundwork for item descriptions (spec: `docs/superpowers/specs/2026-12-18-item-descriptions-design.md`). No new descriptions in this PR.

## What changes
- Seed items get an optional `sourceNote` (300 max, no URLs or markup). It shows only at the top of the Dex card's folded Sources row and never reaches the tracker data.
- Source notes move out of `description` after my hand sort: <moved per category from check-moves>. Split into a description and a note: <split per category>.
- `src/seed/missing-descriptions.txt` lists every live item without a description (<N> ids). The seed test keeps it exact both ways.
- The `shipped-ids` job now also stops a shipped item from joining that list. This PR adds the file, so `GAPS_FILE_ADDED=1` skips the rule once; from the next PR on it holds.

## Safety check
Commit 1 (<COMMIT_1 short sha>) listed exactly the items with no description on main. Every id that joined after it holds its old description as its `sourceNote`:
<check-moves output>

## Checked
- CI test simulated three ways: with the flag (pass), without it (fails on shipped ids), without `MAIN_GAPS` (fails).
- Dex card measured at 320, 768, 1024, 1280, 1600 and 1920 px, 100 % and 200 % text, row closed and open, with a 300-character note: no sideways scroll, note inside the card, 13 px.
- lint, astro check, tests and build pass.

## Side effect I accept
About <moved count> tracker cards lose their two-line text until the January content PRs give them a description.
```

Fill each `<...>` from the real outputs of Task 6 Step 5, Task 7 Step 6 and Task 8 Steps 1 and 2 before opening. Link the PR in the thread.

- [ ] **Step 6: After I merge, re-run the checks on open seed PRs**

The ruleset does not require branches to be up to date, so a PR checked before the merge could still merge green without the ratchet. Right after the merge:

```bash
gh pr list --state open --json number,files --jq '.[] | select(any(.files[]; .path | startswith("src/seed/"))) | .number'
```

For each number printed, update the branch from main (`gh pr update-branch <n>`) so CI runs again with the ratchet, and tell me which PRs were refreshed.

- [ ] **Step 7: Clean up scratch**

Keep `list-gaps.mjs` for Part B. Delete the rest of `.superpowers/descriptions/` (candidates, review page, rulings, apply, check-moves, measure, screenshots, main-ids/main-gaps copies) and list what was deleted in the report.

---

# Part B: the January content flow

Part B starts after the groundwork PR is merged, in January. Tester replies that arrive by 03.01.2027 may change the order.

### Task 9: Settle "contested" and prove the checker

**Files:**
- Modify: `docs/superpowers/specs/2026-12-18-item-descriptions-design.md` (§ 1 and § 11, with my ruling)
- Create (scratch): `.superpowers/descriptions/fetch-page.mjs`, `copy-check.mjs`, `batch.mjs`, `fixtures/`

**Interfaces:**
- Consumes: the merged groundwork (`sourceNote`, the gaps list).
- Produces: `fetch-page.mjs` (CLI `node fetch-page.mjs <url>` prints the page as plain text; also exports `getPage(url): Promise<string | null>`), `copy-check.mjs` (CLI `node copy-check.mjs <lines.json>`), `batch.mjs` (CLI `node batch.mjs <category> <group> [offset] [max]`); the research and checker briefs below.

- [ ] **Step 1: Ask me what "contested" means**

Ask with `AskUserQuestion`, recommendation first:
- **(Recommended) Every location and unlock line needs two agreeing pages; one page plus my own in-game check also counts.** The check uses the `game` source kind that already exists in the schema (`{ "kind": "game", "screen": ["Progress", "..."] }`), so no schema change. A wrong location is the mistake players notice first.
- **Only facts where the pages disagree need a second page.** Faster, and more lines pass in January.

Write my answer into spec § 1 (the "One cited source is enough" bullet) and replace the § 11 bullet with "Settled <date>: <ruling>". Commit on a docs branch and open a docs-only PR (no review gate).

- [ ] **Step 2: Write the fetcher**

Create `.superpowers/descriptions/fetch-page.mjs` with the Write tool:

```js
// Scratch (item descriptions spec §8): fetches a page politely and returns it as plain text.
// Honest user agent; robots.txt read as groups (RFC 9309), with * and $ and the query, and an
// unreachable robots file means no; a disallow for an AI crawler group also means no; at least
// 1 s between requests to one host (the slot is reserved before sleeping, across processes);
// redirects followed by hand, each hop checked; only allowlisted official or press hosts, never a
// blocklisted one, never mygta.gg; challenge pages skipped. Pages are cached in pages/.
// CLI: node .superpowers/descriptions/fetch-page.mjs <url>
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const UA = "rookdex-link-check (+https://github.com/rookdex/rookdex)"
const AI_AGENTS = /^(\*|rookdex.*|gptbot|claudebot|anthropic-ai|ccbot|google-extended)$/i
const dir = fileURLToPath(new URL("pages/", import.meta.url))
mkdirSync(dir, { recursive: true })
const allowlist = JSON.parse(readFileSync("allowlist.json", "utf8"))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sha = (text) => createHash("sha1").update(text).digest("hex")

/** Same reading as matchesPrefix in src/model/tiers.ts: a bare domain covers www and subdomains;
 *  an entry with a path covers that path only. */
function matches(url, entry) {
	const { hostname, pathname, search } = new URL(url)
	const [host, ...rest] = entry.split("/")
	const hostOk = hostname.toLowerCase() === host.toLowerCase() || hostname.toLowerCase().endsWith(`.${host.toLowerCase()}`)
	return hostOk && (rest.length === 0 || `${pathname}${search}`.startsWith(`/${rest.join("/")}`))
}
function hostAllowed(url) {
	if (/(^|\.)mygta\.gg$/i.test(new URL(url).hostname)) return false
	if (allowlist.blocklist.some((e) => matches(url, e))) return false
	return [...allowlist.official, ...allowlist.press].some((e) => matches(url, e))
}

async function polite(url, redirect = "manual") {
	const host = new URL(url).host
	const stamp = `${dir}.last-${host}`
	const last = existsSync(stamp) ? Number(readFileSync(stamp, "utf8")) : 0
	const slot = Math.max(Date.now(), last + 1000)
	writeFileSync(stamp, String(slot))
	await sleep(slot - Date.now())
	try {
		return await fetch(url, {
			headers: { "user-agent": UA, accept: "text/html,*/*;q=0.8", "accept-language": "en" },
			redirect,
			signal: AbortSignal.timeout(20_000),
		})
	} catch {
		return null
	}
}

const toRegex = (rule) =>
	new RegExp(`^${rule.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`)

/** Disallow rules from every group that names us, *, or an AI crawler. null: unreachable. */
async function robotsRules(origin) {
	const file = `${dir}robots-${sha(origin)}.json`
	if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"))
	const res = await polite(`${origin}/robots.txt`, "follow")
	if (res === null || res.status >= 500) return null // never cached: retry next run
	const rules = []
	if (res.ok) {
		let agents = []
		let inRules = false
		for (const raw of (await res.text()).split(/\r?\n/)) {
			const line = raw.replace(/#.*/, "").trim()
			const at = line.indexOf(":")
			if (at < 0) continue
			const field = line.slice(0, at).trim().toLowerCase()
			const value = line.slice(at + 1).trim()
			if (field === "user-agent") {
				if (inRules) agents = []
				inRules = false
				agents.push(value)
			} else if (field === "allow" || field === "disallow") {
				inRules = true
				if (field === "disallow" && value && agents.some((a) => AI_AGENTS.test(a))) rules.push(value)
			}
		}
	}
	writeFileSync(file, JSON.stringify(rules))
	return rules
}

async function robotsAllow(url) {
	const { origin, pathname, search } = new URL(url)
	const rules = await robotsRules(origin)
	if (rules === null) return false
	return !rules.some((rule) => toRegex(rule).test(`${pathname}${search}`))
}

const ENTITIES = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', mdash: " ", ndash: " ", hellip: "..." }
const toText = (html) =>
	html
		.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
		.replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
		.replace(/[\u2018\u2019]/g, "'")
		.replace(/\s+/g, " ")
		.trim()

/** The page as plain text, or null when it is off the allowlist, disallowed, blocked or unreachable. */
export async function getPage(url) {
	const cache = `${dir}${sha(url)}.txt`
	if (existsSync(cache)) return readFileSync(cache, "utf8")
	let current = url
	for (let hop = 0; hop <= 5; hop++) {
		if (!hostAllowed(current) || !(await robotsAllow(current))) return null
		const res = await polite(current)
		if (res === null) return null
		if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
			current = new URL(res.headers.get("location"), current).href
			continue
		}
		if (!res.ok) return null
		const text = toText(await res.text())
		// A challenge page instead of the article: skip it, never work around it.
		if (/just a moment|verify you are human|enable javascript and cookies|captcha/i.test(text.slice(0, 2000)))
			return null
		writeFileSync(cache, text)
		return text
	}
	return null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const text = await getPage(process.argv[2])
	console.log(text ?? "SKIPPED: off the allowlist, disallowed by robots.txt, blocked, or unreachable")
}
```

- [ ] **Step 3: Write the copy check**

Create `.superpowers/descriptions/copy-check.mjs` with the Write tool:

```js
// Scratch (item descriptions spec §7): flags any run of 8 or more words that a line or a note
// shares with a page it read. Deterministic, so the checker agent does not have to judge it.
// lines.json: [{ "id", "description"?, "sourceNote"?, "read": [url, ...] }]
// Run: node .superpowers/descriptions/copy-check.mjs <lines.json>
import { readFileSync } from "node:fs"
import { getPage } from "./fetch-page.mjs"

const RUN = 8
// Apostrophes (straight or curly) are dropped on both sides, so "don't" and "don’t" match.
const words = (text) => text.toLowerCase().replace(/['\u2018\u2019]/g, "").match(/[\p{L}\p{N}]+/gu) ?? []
const runs = (list) => {
	const out = new Set()
	for (let i = 0; i + RUN <= list.length; i++) out.add(list.slice(i, i + RUN).join(" "))
	return out
}
const lines = JSON.parse(readFileSync(process.argv[2], "utf8"))
const flagged = []
for (const line of lines) {
	for (const field of ["description", "sourceNote"]) {
		if (!line[field]) continue
		const mine = runs(words(line[field]))
		for (const url of line.read) {
			const page = await getPage(url)
			if (page === null) continue
			const theirs = runs(words(page))
			const shared = [...mine].filter((run) => theirs.has(run))
			if (shared.length > 0) flagged.push({ id: line.id, field, url, run: shared[0] })
		}
	}
}
console.log(JSON.stringify(flagged, null, "\t"))
console.log(`${flagged.length} copied runs in ${lines.length} lines`)
process.exitCode = flagged.length > 0 ? 1 : 0
```

- [ ] **Step 4: Write the batch builder**

Create `.superpowers/descriptions/batch.mjs` with the Write tool:

```js
// Scratch (item descriptions spec §8): one research batch from the gaps list. Run from the repo
// root: node .superpowers/descriptions/batch.mjs <category> <group> [offset] [max]
// Writes batch-<category>-<group>-<offset>.json: each listed item's id, name, set and cited pages.
import { readFileSync, writeFileSync } from "node:fs"

const [category, group, offset = "0", max = "150"] = process.argv.slice(2)
const listed = new Set(
	readFileSync("src/seed/missing-descriptions.txt", "utf8")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l && !l.startsWith("#"))
)
const file = JSON.parse(readFileSync(`src/seed/categories/${category}/${group}.json`, "utf8"))
const urls = (sources = []) => sources.filter((s) => s.url).map((s) => ({ url: s.url, title: s.title }))
const story = (item) => (item.spoiler ?? file.spoiler) === "story"
const skipped = file.items.filter((item) => listed.has(item.id) && !item.retired && story(item)).length
const items = file.items
	.filter((item) => listed.has(item.id) && !item.retired && !story(item))
	.slice(Number(offset), Number(offset) + Number(max))
	.map((item) => ({
		id: item.id,
		name: item.name,
		set: item.set,
		spoiler: item.spoiler ?? file.spoiler,
		sourceNote: item.sourceNote,
		pages: [...urls(item.sources), ...urls(file.sources)],
	}))
const out = `.superpowers/descriptions/batch-${category}-${group}-${offset}.json`
writeFileSync(out, `${JSON.stringify({ category, group, items }, null, "\t")}\n`)
console.log(`${out}: ${items.length} items; story items skipped: ${skipped} (a subagent handles them, ids only)`)
```

- [ ] **Step 5: Prove the checker on a fixture batch (spec §10)**

Build a fixture batch from 3 real listed vehicles: `node .superpowers/descriptions/batch.mjs vehicles cars 0 3`, renamed to `fixtures/batch.json`. Write `fixtures/lines.json` by hand with 3 lines:
1. A clean line in my own words, backed by a cited page.
2. A **planted copied run**: a line that pastes 9 consecutive words from its backing page, chosen so the run crosses a contraction the page writes as `&#8217;` or a curly apostrophe (fetch the page with `fetch-page.mjs`, copy the words).
3. A clean description plus a **planted plot-event note**, invented and not a real story fact: `"sourceNote": "Both guides say the owner is killed in the final story mission."`

Run the checker agent (brief below) on `fixtures/lines.json`. Expected: it drops line 2 (copy check) and line 3 (spoiler rule) and keeps line 1. If either plant gets through, fix the brief and run again before any content PR.

Prove the fetcher's guards in the same step, with a throwaway script that calls `getPage` and the robots parser on fixtures: a blocklisted host returns null; a URL that redirects off the allowlist returns null; each of these robots files blocks its path: `User-agent: *` + `User-agent: Googlebot` + `Disallow: /guides/` (blocks `/guides/x`), `Disallow: /*?print=` (blocks `/a?print=1`), `User-agent: GPTBot` + `Disallow: /` (blocks everything); two `fetch-page.mjs` runs started at once against one host log request times at least 1 s apart. Delete the script afterwards.

Before the first content PR, read the terms of the 3 or 4 hosts expected to carry most lines (check `allowlist.json` press entries against the batch pages) for a ban on automated reading or AI use. A host whose terms forbid it is left out of the briefs. Note the result in the first content PR body.

**Research agent brief** (one per batch; fill the `<...>` from the batch file):

```text
You write item descriptions for Rookdex, a GTA VI tracker. Batch: .superpowers/descriptions/batch-<category>-<group>-<offset>.json (<n> items).

For each item, read the pages it cites, using only:
  node .superpowers/descriptions/fetch-page.mjs <url>
Never fetch with any other tool, and fetch one page at a time (no parallel calls). Never fetch mygta.gg. A "SKIPPED" result means skip that page; never work around it.
You may read a page that is not cited yet only if its host is in allowlist.json; such a page goes in "addSources".

Write one line per item, in English with US spelling, in your own words: never 8 or more words in a row from any page. One sentence, aiming under 120 characters; a second sentence only for a fact the player needs (where it is, how to unlock it); never over 300 characters. No URLs, no < or >, no em dashes, no "as shown" (cards may get pictures later).
What the line says for this category: <the § 7 line for the category>.
Contested facts: <my § 1 ruling from Task 9>. When pages disagree, write no description: write a "sourceNote" that says, in your own words, what they disagree on.
Spoilers: mission names are fine. Plot events and character fates never go in a description or a note. Story material you read stays with you.

Return JSON only:
{ "lines": [ { "id", "description"?, "sourceNote"?, "dropSourceNote"?: true, "backedBy": "<url>", "read": ["<every url you read for it>"], "addSources"?: [ { "url", "title" } ] } ],
  "cannot": [ { "id", "reason" } ] }
Set "dropSourceNote" only when the item's current sourceNote is no longer true (for example "Only one guide names this store so far" when you found a second page).
```

**Checker agent brief** (a fresh agent; it never sees the research agent's reasoning):

```text
You check item description lines for Rookdex against their pages. Input: <lines file> (JSON lines from a research run).

1. Run: node .superpowers/descriptions/copy-check.mjs <lines file>
   Every flagged line fails.
2. For every other line, read the page in "backedBy" and every page in "read" with:
   node .superpowers/descriptions/fetch-page.mjs <url>
   One page at a time, never in parallel. The line passes only if the backing page states every fact in it (name, place, unlock, type). Paraphrase is fine; an added fact is not. Contested facts: <my § 1 ruling>.
3. Spoiler rule, on both "description" and "sourceNote": mission names are fine; any plot event or character fate fails the line.
4. Style: English, US spelling, no URLs, no < or >, no em dashes, at most 300 characters.

Return JSON only: { "passed": ["<id>", ...], "failed": [ { "id", "rule": "copy" | "fact" | "spoiler" | "style", "why": "<one short line, no story detail>" } ] }
Never quote story material in "why".
```

### Task 10: One content PR (repeat per batch)

**Order (spec §8):** vehicles; weapons with equipment; animals; collections; activities; challenges, robberies and gangs. At most about 150 items per PR, so big groups split with `batch.mjs`'s offset. Every category with ids on the gaps list gets a slot. Contacts and places only if the hand sort moved notes there.

**Files:**
- Modify: `src/seed/categories/<category>/<group>.json`
- Modify: `src/seed/missing-descriptions.txt` (regenerated)
- Create (scratch): `.superpowers/descriptions/apply-lines.mjs` (once, reused)

**Interfaces:**
- Consumes: `batch.mjs`, `fetch-page.mjs`, `copy-check.mjs`, `list-gaps.mjs`, both briefs.
- Produces: one PR that shrinks the gaps list.

- [ ] **Step 1: Branch and batch**

```bash
cd ../rookdex-lf
git fetch origin
git switch -c content/descriptions-<category>-<group>[-<offset>] origin/main
node .superpowers/descriptions/batch.mjs <category> <group> <offset> 150
```

- [ ] **Step 2: Research, then check**

Start the research agent with its brief on the batch file and save its JSON as `research-<batch>.json`. Then start a fresh checker agent with its brief on that file. Keep only the lines whose ids are in `passed` and save them as `checked-<batch>.json` (same line shape). Failed and `cannot` items stay on the gaps list.

- [ ] **Step 3: Apply the checked lines**

Create `.superpowers/descriptions/apply-lines.mjs` once, with the Write tool:

```js
// Scratch (item descriptions spec §8): writes checked lines into one group file. Run from the repo
// root: node .superpowers/descriptions/apply-lines.mjs <category> <group> <checked.json>
// then: node .superpowers/descriptions/list-gaps.mjs && npx biome format --write src/seed/categories
import { readFileSync, writeFileSync } from "node:fs"

const [category, group, checkedPath] = process.argv.slice(2)
const path = `src/seed/categories/${category}/${group}.json`
const file = JSON.parse(readFileSync(path, "utf8"))
const lines = new Map(JSON.parse(readFileSync(checkedPath, "utf8")).map((line) => [line.id, line]))

/** Keys in their order; the description goes after `precedent`, or after `status` without one. */
function withLine(item, line) {
	const out = {}
	const after = "precedent" in item ? "precedent" : "status"
	for (const [key, value] of Object.entries(item)) {
		if (key === "description") continue
		if (key === "sourceNote" && (line.dropSourceNote || line.sourceNote !== undefined)) continue
		out[key] = value
		if (key === after) {
			if (line.description !== undefined) out.description = line.description
			if (line.sourceNote !== undefined) out.sourceNote = line.sourceNote
		}
	}
	const known = new Set(out.sources.filter((s) => s.url).map((s) => s.url))
	for (const source of line.addSources ?? [])
		if (!known.has(source.url)) out.sources = [...out.sources, source]
	return out
}

let described = 0
let noted = 0
file.items = file.items.map((item) => {
	const line = lines.get(item.id)
	if (!line) return item
	lines.delete(item.id)
	if (line.description !== undefined) described++
	else if (line.sourceNote !== undefined) noted++
	return withLine(item, line)
})
if (lines.size > 0) throw new Error(`not in ${path}: ${[...lines.keys()].join(", ")}`)
writeFileSync(path, `${JSON.stringify(file, null, "\t")}\n`)
console.log(`${path}: ${described} descriptions, ${noted} notes only`)
```

Run:

```bash
node .superpowers/descriptions/apply-lines.mjs <category> <group> .superpowers/descriptions/checked-<batch>.json
node .superpowers/descriptions/list-gaps.mjs
npx biome format --write src/seed/categories
git diff --stat
```

Expected: the counts, the new list total (lower by the description count), and a diff in one group file plus the list.

- [ ] **Step 4: Test, review, PR**

```bash
npm run lint
npm test
npm run build
```

Expected: pass. "unlisted source host" from the seed test means an `addSources` page is off the allowlist: drop that source and its line. Then `/code-review high`, `git status -sb`, push, and open the PR with a body (unique temp file) that lists:
- every new description with its backing source, so I can spot-check;
- the number of ids left on the gaps list;
- how many lines rest on each host, so no single source carries a category;
- the failed and `cannot` counts (ids only, no story detail).

Link the PR in the thread. Delete the batch, research and checked files for this batch.

> Stress-tested 2026-12-18 (skill 963c211): 12 applied, 0 adapted, 0 decided by me.
