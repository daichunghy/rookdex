// Loads every external link the site ships and reads the page behind it: the seed's sources and
// every external <a href> in the built pages. A link can answer 200 and still be dead (a retired
// page that says so), so the page text counts as much as the status. Run by hand after a build
// (npm run build && npm run check:links), never in CI: other people's servers make it flaky.
// Exits 1 when a link is dead or reads as dead. Bot-blocked and script-only pages are listed
// apart, since only a browser can tell whether they still hold the content.
import { readFile, stat } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { JSDOM } from "jsdom"
import { listFiles } from "./precache.mjs"

const SITE = "https://rookdex.app"

/** Below this many characters of text the page holds too little to read without a browser. */
export const SCRIPT_ONLY_CHARS = 200

/** Below this many characters a not-found phrase anywhere in the text marks the page as dead. */
export const SHORT_PAGE_CHARS = 1500

const NOT_FOUND = [
	/\b404\b/,
	/page not found/,
	/not be found/,
	/no longer available/,
	/(does not|doesn't|no longer) exists?/,
	/has been (removed|retired|deleted)/,
	/page (you requested|you are looking for|you're looking for)/,
	/isn't available/,
]

const CHALLENGE = [
	/^just a moment/,
	/attention required/,
	/access denied/,
	/are you a (human|robot)/,
]

/** Every http(s) URL among the string values of `data`, each with the id of its nearest item. */
export function seedUrls(data, file) {
	const found = []
	const walk = (value, id) => {
		if (typeof value === "string") {
			if (/^https?:\/\//.test(value))
				found.push({ url: value, where: `${file} ${id ?? ""}`.trim() })
		} else if (Array.isArray(value)) {
			for (const item of value) walk(item, id)
		} else if (value && typeof value === "object") {
			const own = typeof value.id === "string" ? value.id : id
			for (const child of Object.values(value)) walk(child, own)
		}
	}
	walk(data, undefined)
	return found
}

/** Every external `<a href>` in a built page. Same-site, relative and mailto links are skipped. */
export function pageUrls(html, file, site = SITE) {
	const { document } = new JSDOM(html).window
	const host = new URL(site).host
	const found = []
	for (const a of document.querySelectorAll("a[href]")) {
		let url
		try {
			url = new URL(a.getAttribute("href") ?? "", `${site}/`)
		} catch {
			continue
		}
		if (!/^https?:$/.test(url.protocol) || url.host === host) continue
		found.push({ url: url.href, where: file })
	}
	return found
}

/** The page's title, its first heading and its visible text, each with runs of space collapsed. */
export function readPage(html) {
	const clean = (s) =>
		(s ?? "")
			.replace(/<[^>]+>/g, " ")
			.replace(/&nbsp;|&#160;/g, " ")
			.replace(/&amp;/g, "&")
			.replace(/&#39;|&apos;|&rsquo;/g, "'")
			.replace(/\s+/g, " ")
			.trim()
	const body = html.replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ")
	return {
		title: clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]),
		heading: clean(body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]),
		text: clean(body),
	}
}

/**
 * What a response says about its link: "ok", "dead", "soft-dead", "blocked" or "script-only",
 * with a short note. `error` is the fetch failure's code when no response came; `html` is missing
 * when the answer isn't a page (a PDF, an image).
 */
export function classify({ url, status, finalUrl, html, error }) {
	if (error) {
		return error === "ENOTFOUND"
			? { kind: "dead", note: "host not found" }
			: { kind: "unreachable", note: error }
	}
	if (html === undefined && status < 400) return { kind: "ok", note: `${status}, not a page` }
	const page = readPage(html ?? "")
	const lead = `${page.title} ${page.heading}`.toLowerCase()
	if (status === 401 || status === 403 || status === 429)
		return { kind: "blocked", note: String(status) }
	if (CHALLENGE.some((re) => re.test(page.title.toLowerCase()))) {
		return { kind: "blocked", note: `${status} challenge page` }
	}
	if (status >= 400) return { kind: "dead", note: String(status) }
	const from = new URL(url)
	const to = new URL(finalUrl ?? url)
	if (
		from.pathname.length > 1 &&
		to.pathname === "/" &&
		to.host.replace(/^www\./, "") === from.host.replace(/^www\./, "")
	) {
		return { kind: "soft-dead", note: `redirects to the home page ${to.href}` }
	}
	if (/\/(404|not-found)\/?$/.test(to.pathname))
		return { kind: "soft-dead", note: `redirects to ${to.href}` }
	const short = page.text.length < SHORT_PAGE_CHARS
	const phrase = NOT_FOUND.find(
		(re) => re.test(lead) || (short && re.test(page.text.toLowerCase()))
	)
	if (phrase) {
		const where = page.title || page.heading || page.text.slice(0, 80)
		return { kind: "soft-dead", note: `${status}, reads "${where.slice(0, 80)}"` }
	}
	if (page.text.length < SCRIPT_ONLY_CHARS)
		return { kind: "script-only", note: `${page.text.length} characters` }
	return { kind: "ok", note: String(status) }
}

/** Says what it is. A site that turns it away is listed as blocked for a read by hand. */
const UA = "rookdex-link-check (+https://github.com/rookdex/rookdex)"

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One GET with redirects followed. A 5xx or a dropped connection gets a second try; a 429 waits
 *  for its Retry-After (or 5 s, then 10 s) and tries again, twice at most. */
async function load(url) {
	let failure
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			const response = await fetch(url, {
				headers: { "user-agent": UA, accept: "text/html,*/*;q=0.8", "accept-language": "en" },
				redirect: "follow",
				signal: AbortSignal.timeout(20_000),
			})
			const type = response.headers.get("content-type") ?? ""
			let html
			if (type.includes("html")) html = await response.text()
			else await response.body?.cancel()
			if (response.status === 429 && attempt < 2) {
				const after = Number(response.headers.get("retry-after"))
				await wait(Math.min(after > 0 ? after * 1000 : 5000 * (attempt + 1), 30_000))
				continue
			}
			if (response.status >= 500 && attempt === 0) continue
			return { url, status: response.status, finalUrl: response.url, html }
		} catch (error) {
			failure = error.cause?.code ?? error.name
			if (failure === "ENOTFOUND" || attempt >= 1) return { url, error: failure }
		}
	}
	return { url, error: failure ?? "no answer" }
}

/** The page after its scripts have run, for one that answered with almost no text. */
async function render(browser, url) {
	const page = await browser.newPage({ locale: "en-US" })
	try {
		const response = await page.goto(url, { waitUntil: "load", timeout: 30_000 })
		await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {})
		return {
			url,
			status: response?.status() ?? 0,
			finalUrl: page.url(),
			html: await page.content(),
		}
	} catch (error) {
		return { url, error: error.name }
	} finally {
		await page.close()
	}
}

/** Runs `task` over `items`, at most `total` at once and one at a time against each host. */
async function pool(items, task, total = 8) {
	const busy = new Set()
	const queue = [...items]
	const results = []
	const next = async () => {
		while (queue.length > 0) {
			const index = queue.findIndex((item) => !busy.has(new URL(item).host))
			if (index === -1) {
				await wait(50)
				continue
			}
			const [item] = queue.splice(index, 1)
			const host = new URL(item).host
			busy.add(host)
			results.push(await task(item))
			busy.delete(host)
		}
	}
	await Promise.all(Array.from({ length: total }, next))
	return results
}

async function main() {
	const root = fileURLToPath(new URL("..", import.meta.url))
	const dist = join(root, "dist")
	if (!(await stat(dist).catch(() => null))) {
		console.error(
			"No dist/ folder: run npm run build first, so the built pages' links are checked too."
		)
		process.exit(2)
	}
	const filter = process.argv[2]
	const found = []
	for (const file of (await listFiles(join(root, "src/seed"))).filter((f) => f.endsWith(".json"))) {
		const data = JSON.parse(await readFile(join(root, "src/seed", file), "utf8"))
		found.push(...seedUrls(data, `src/seed/${file}`))
	}
	for (const file of (await listFiles(dist)).filter((f) => f.endsWith(".html"))) {
		found.push(...pageUrls(await readFile(join(dist, file), "utf8"), `dist/${file}`))
	}
	const where = new Map()
	for (const { url, where: w } of found) {
		if (filter && !url.includes(filter)) continue
		where.set(url, (where.get(url) ?? new Set()).add(w))
	}
	console.log(`Checking ${where.size} external links...`)
	const results = await pool([...where.keys()], async (url) => ({
		url,
		...classify(await load(url)),
	}))

	// Pages that answered but build their text by script get read again after it runs.
	const scripted = results.filter((r) => r.kind === "script-only")
	if (scripted.length > 0) {
		console.log(`Rendering ${scripted.length} script-built pages in Chromium...`)
		const { chromium } = await import("@playwright/test")
		const browser = await chromium.launch()
		const rendered = await pool(
			scripted.map((r) => r.url),
			async (url) => ({ url, ...classify(await render(browser, url)) }),
			4
		)
		await browser.close()
		for (const r of rendered) {
			Object.assign(
				results.find((x) => x.url === r.url),
				r,
				{ note: `${r.note}, rendered` }
			)
		}
	}

	const groups = [
		["dead", "Dead"],
		["soft-dead", "Answers, but reads as dead"],
		["unreachable", "No answer twice (read by hand)"],
		["script-only", "Still empty after rendering (read by hand)"],
		["blocked", "Turns automated requests away (read by hand)"],
	]
	for (const [kind, label] of groups) {
		const hits = results.filter((r) => r.kind === kind).sort((a, b) => a.url.localeCompare(b.url))
		if (hits.length === 0) continue
		console.log(`\n${label}: ${hits.length}`)
		for (const hit of hits) {
			const uses = [...where.get(hit.url)]
			const more = uses.length > 2 ? ` and ${uses.length - 2} more` : ""
			console.log(`  ${hit.url}\n    ${hit.note}; in ${uses.slice(0, 2).join(", ")}${more}`)
		}
	}
	const failing = results.filter((r) => r.kind === "dead" || r.kind === "soft-dead").length
	console.log(
		`\n${results.filter((r) => r.kind === "ok").length} ok, ${failing} dead or reading as dead.`
	)
	process.exit(failing > 0 ? 1 : 0)
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]))
	await main()
