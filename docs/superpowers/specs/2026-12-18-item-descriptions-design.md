# Rookdex: Item descriptions spec

Written 18.12.2026 from the item descriptions brainstorm (17.12 and 18.12). I want every item card to say what the item is, in a line a player can trust. Today 660 of 3125 live items have a `description`, and about 255 of those are source notes ("Only one guide names this store so far"), not descriptions. Real coverage is closer to 405. This spec splits source notes into their own field, adds a list of the items still waiting for a description with a test that keeps it honest, and sets the rules for the January research that fills the gaps.

## 1. What I agreed to

- **English only.** Every other seed text is English. Norwegian descriptions would be a separate step, if ever.
- **Source notes get their own field, `sourceNote`.** `description` only ever describes the item, so coverage can be counted and tested.
- **One short sentence, aiming under 120 characters.** A second sentence only for a fact the player needs (where it is, how to unlock it). 300 characters stays the hard cap.
- **One cited source is enough.** A page that backs a line and is not cited yet gets added to the item's sources. A contested fact (location, unlock) needs two pages that agree. When pages disagree, the item gets a source note and no description. Every line is in my own words, never copied.
- **Cards stay as clean as possible.** The description stays where it is on both cards. The source note only shows inside the folded Sources row on the Dex card. No card face shows a note.
- **No placeholder text.** An item with no verified description shows name and meta only, and its id is on the gaps list (§ 4).
- **An item that has a description on main can never lose it.** New items may join the gaps list; the diff shows it.
- **Mission names are allowed** in a description ("Unlocks after the mission X"). The app exists to tell players what exists and how to get it. Plot events and character fates never go in a description: they go in a `gate` tip.
- **Research runs per group, with a fresh checker** (§ 8), in January. Tester replies that arrive by 03.01.2027 can change the order.

### Non-goals

- **No Norwegian descriptions** (see above).
- **No `locations`.** No live item uses them yet. A collection's description is its where-hint in words; map positions belong to the map spec.
- **No tracker change.** The tracker card keeps its two-line description and chevron. It never shows a source note.
- **No spoiler flag on the description.** The rule in § 7 keeps spoilers out of it instead.
- **No new text in the groundwork PR.** It moves notes and adds the list and the checks. Descriptions come in the content PRs.
- **No pictures yet.** § 6 reserves their place on the card; a separate pictures spec decides what they are, where they come from and what the law allows.

## 2. Today

Counted 17.12.2026 over live items (retired skipped):

| Category | Missing a description |
|---|---|
| Collections | 991 |
| Activities | 605 |
| Vehicles | 450 |
| Animals | 255 |
| Challenges | 80 |
| Weapons | 66 |
| Equipment | 12 |
| Robberies | 6 |

Contacts, gangs and places have a description on every item. Of the 660 descriptions, a rough keyword match finds about 255 source notes: 154 of 165 robberies, 46 of 64 collections, 31 of 60 activities and 24 of 40 gangs.

## 3. The data

- **Schema** (`src/model/schema.ts`, `src/model/limits.ts`): `itemInputSchema` gets `sourceNote: text(TEXT.sourceNote).optional()`, with `TEXT.sourceNote = 300`. `text()` already refuses URLs and markup. `description` does not change.
- **Build:** no code change. `buildItem` in `seedBuild.ts` spreads the rest of the input into the `SeedItem`, so `sourceNote` reaches the Dex card on its own.
- **Delivery:** no code change. `buildChunks` in `seedDelivery.ts` copies only `description` and `precedent` into the tracker chunks, so `sourceNote` never ships to the tracker. A test pins that (§ 10).
- **Migration** (groundwork PR): every source note moves from `description` to `sourceNote`. I sort them by hand, starting from the keyword list, because some matches are real descriptions. A text that holds both a description and a note is split into the two fields. The PR body reports how many moved in each category.

## 4. The gaps list

- **File:** `src/seed/missing-descriptions.txt`, one id per line, sorted, with a `#` comment header. Same format as `shipped-ids.txt`, read by the same parser. `parseShipped` takes the file name as a parameter, so its errors name the right file.
- **Seed test** (`src/model/seed.test.ts`):
  - every live item without a `description` is on the list;
  - every listed id is a live item that still has no `description`. Writing a description therefore forces its id off the list in the same PR;
  - the list is sorted and has no duplicate id;
  - the "no stray file" test in the same file adds `missing-descriptions.txt` to the names it expects in `src/seed/`.
- After the groundwork PR the list holds about 2,720 ids (2,465 missing today plus the moved notes). Each content PR shrinks it.

## 5. The ratchet

The seed test keeps the list true. The ratchet stops a shipped item from losing its description and hiding on the list.

- **Where:** the existing `shipped-ids` job in `.github/workflows/ci.yml`. It already reads main's `shipped-ids.txt`; it also reads main's `missing-descriptions.txt` the same way.
- **Rule:** an id that is on this branch's list but not on main's must not be in main's `shipped-ids.txt`. A new item may join the list. An item that shipped with a description may not.
- **Renames:** a listed item whose `replaces` names an id that is in main's `shipped-ids.txt` and not on main's list also fails. Without this, retiring a described item and adding its twin with no description would get past the rule.
- **First PR:** the groundwork PR adds the file, so main has no list yet. The "Read main's list" step gets a second `git diff --diff-filter=A` check for `missing-descriptions.txt` and passes an explicit `GAPS_FILE_ADDED=1` when this branch adds it. Only that flag skips the rule. That is what lets the moved notes join the list once. From the next PR on, the rule holds.
- **No silent pass:** an empty list on main does not skip the rule (unlike `ciShippedErrors`, which skips on empty text), so the ratchet still holds when the list reaches zero. The test fails, not skips, when `MAIN_SHIPPED_IDS` is set but `MAIN_GAPS` is not.
- **Code:** a pure function `ciGapsErrors(mainGaps, headGaps, mainShipped, headSeed)` in `seedBuild.ts` next to `ciShippedErrors`, called from `shippedIds.ci.test.ts`. Any read error other than "this branch adds the file" fails the job, as today.
- **Groundwork safety check:** the rule is skipped in the PR with the most hand edits, so that PR builds the list in two commits. Commit 1 lists exactly the 2,465 items that have no description on main. A one-off script then checks that every id added after commit 1 has a `sourceNote`, so no real description was deleted by mistake. Its output goes in the PR body.

## 6. Card display

- **Description:** no change on either card.
- **Dex card** (`src/components/dex/DexCard.astro`): when an item has a `sourceNote`, it renders as `<p class="source-note" lang={itemLang}>` at the top of the folded Sources row (`card-sources`), above the `SourceList`. Muted text at the row's 13 px (0.8125rem), no label of its own. The row's label stays "Sources (n)" and counts only sources. Every built item has at least one source (the group header's sources join in), so the row is always there to hold the note.
- **Tracker card:** no change.
- **Picture slot:** the Dex card keeps the top of the card, above the name, free for one picture per item, full card width at a fixed aspect ratio so the card never shifts when it loads. This spec adds no field, markup or CSS for it. The pictures spec sets the ratio, the tracker card's share, credit and the Android rule. Descriptions never lean on a picture ("as shown"), so no text needs rewriting when pictures arrive.
- **Side effect I accept:** the about 255 items whose note moves show name and meta only on the tracker until a content PR gives them a description. The groundwork PR ships on its own anyway, so it stays small to review.

## 7. Writing rules

- **Length:** § 1. Own words; no run of eight or more words copied from a page.
- **What each category's line says:**
  - **Collections:** where it is, in words.
  - **Activities:** what you do and where it starts.
  - **Vehicles:** what it is, what it is styled after, and how to get it if it is not a street spawn.
  - **Animals:** where it lives and how to catch it (hunting or fishing).
  - **Challenges:** what completes it, in the game's terms.
  - **Weapons:** what it does in play. Variants keep "A variant of X."
  - **Equipment:** what it is for and where to get it.
  - **Robberies:** where it is and what sets it apart.
  - **Gangs:** who they are and where they operate. About 24 of 40 gang texts are notes that move in the groundwork PR.
  - **Contacts and places:** what they are and where to find them. Every item has a description today; this line covers any whose text turns out to be a note in the hand sort.
- **Spoilers:** mission names are fine. Plot events and character fates go in a `gate` tip (at most 3 tips per item), never in the description or the source note.
- **Source note:** says what the sources do or don't agree on, in own words, with no URLs. The spoiler rule above applies to it too.

## 8. Research flow

- **Per group, two agents:**
  - A **research agent** reads the pages cited on each item and writes one line per item following § 7. Each line names the page that backs it and lists every page the agent read for it. It may add a page that is not cited yet only from a host already on the source allowlist; adding a host is its own change. Items it can't describe come back on a list.
  - A **checker agent**, started fresh without the research agent's reasoning, checks every line against the page that backs it and against every other page listed for it, so a run copied from any of them is caught. It also checks the spoiler rule on lines and notes. A line that fails is dropped and its item stays on the gaps list.
- **Fetching:** the honest user agent `rookdex-link-check`, `robots.txt` respected, and at least one second between requests to the same host. Bot-protected pages are skipped, never worked around. mygta.gg is never fetched.
- **Spoilers in research:** story material the agents read stays with them. Only lines that pass § 7 come back.
- **Order:** vehicles; weapons with equipment; animals; collections; activities; challenges, robberies and gangs. Big categories split by group, at most about 150 items per PR, about 20 content PRs in all. Every category with ids on the gaps list has a slot.
- **Each content PR body** lists every new description with its source, so I can spot-check, the number of ids left on the gaps list, and how many lines rest on each host, so no single source carries a category.

## 9. Delivery

1. **Groundwork PR:** schema field, Dex card display, the note migration, the gaps list, the seed test and the ratchet. No new descriptions.
2. **Content PRs** in the order in § 8, from January.

## 10. Testing

- **Schema:** `sourceNote` accepts plain text up to 300 characters and refuses URLs, markup and 301 characters.
- **Seed test:** both directions in § 4, with fixtures for a missing id, a stale id, a retired id, an unsorted list and a duplicate id.
- **Ratchet:** `ciGapsErrors` unit tests for a new item joining (passes), a shipped item joining (fails), an id leaving (passes), a replacing item joining in place of a described shipped id (fails), and a shipped id joining when main's list has zero ids (fails). The workflow test fails when `MAIN_GAPS` is missing.
- **Research checker:** before the first content PR, a fixture batch with a planted copied run and a planted plot-event note. The checker must drop both.
- **Delivery:** a chunk built from an item with a `sourceNote` does not contain it.
- **Dex page:** the note renders inside `.card-sources`, never on the card face, with the item's `lang`.
- **Measured** at 320, 768, 1024, 1280, 1600 and 1920 px and at 200 % text, with the Sources row open and closed, using a 300-character note.

## 11. Open points

- **What "contested" means** (§ 1): every location and unlock line, or only facts where sources disagree. A "Checked in game" source kind (no URL, like "In-game Progress menu") could count as the second source for a few items, not as a check of every item. Settle before the first content PR.
- **Hand sort outcome:** the exact number of moved notes is known only after the sort. The PR reports it; nothing else depends on it.

> Stress-tested 2026-12-18 (skill 963c211): 7 applied, 1 adapted, 0 decided by me (1 open, § 11).
