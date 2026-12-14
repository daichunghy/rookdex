// Loads every external link the site ships and reads the page behind it: the seed's sources and
// every external <a href> in the built pages. A link can answer 200 and still be dead (a retired
// page that says so), so the page text counts as much as the status. Run by hand after a build
// (npm run build && npm run check:links), never in CI: other people's servers make it flaky.
// Exits 1 when a link is dead or reads as dead. A page that turns the checker away, moves to
// another site or never answers is listed apart for a read by hand. The checker names itself and
// never works around a bot check: only a plain 200 with almost no text is opened in a browser.
import { lookup } from "node:dns/promises"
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

/** Phrases a retired or missing page uses. A bare "404" counts only in the title or the first
 *  heading (see classify); in the text it needs "not found" or "error" beside it. */
const NOT_FOUND = [
	/page not found/,
	/\b404\b.{0,20}not found|not found.{0,20}\b404\b|error 404/,
	/not be found/,
	/no longer available/,
	/(does not|doesn't|no longer) exists?/,
	/has been (removed|retired|deleted)/,
	/page (you requested|you are looking for|you're looking for)/,
	/(page|content|video|post|account|item|article) isn't available/,
]

const CHALLENGE = [
	/^just a moment/,
	/attention required/,
	/access denied/,
	/are you a (human|robot)/,
	/request unsuccessful/,
]

/** Response headers a bot check sets on the page it shows instead of the real one. */
const CHALLENGE_HEADERS = ["cf-mitigated", "x-amzn-waf-action"]

/** Every http(s) URL among the string values of `data`, each with the id of its nearest item.
 *  A retired item is skipped: it ships its id and name only, never its sources. */
export function seedUrls(data, file) {
	const found = []
	const walk = (value, id) => {
		if (typeof value === "string") {
			if (/^https?:\/\//.test(value))
				found.push({ url: value, where: `${file} ${id ?? ""}`.trim() })
		} else if (Array.isArray(value)) {
			for (const item of value) walk(item, id)
		} else if (value && typeof value === "object") {
			if (value.retired === true) return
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

/** The page's title, its first heading and its visible text, each with runs of space collapsed
 *  and curly apostrophes made straight. */
export function readPage(html) {
	const clean = (s) =>
		(s ?? "")
			.replace(/<[^>]+>/g, " ")
			.replace(/&nbsp;|&#160;/g, " ")
			.replace(/&#39;|&#x27;|&#x2019;|&apos;|&rsquo;|&#8217;|’/gi, "'")
			// Last, so "&amp;#39;" stays the text "&#39;" instead of being decoded twice.
			.replace(/&amp;/g, "&")
			.replace(/\s+/g, " ")
			.trim()
	const body = html.replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ")
	return {
		title: clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]),
		heading: clean(body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]),
		text: clean(body),
	}
}

const bareHost = (url) => url.host.replace(/^www\./, "")

/**
 * What a response says about its link, with a short note: "ok", "dead" (404, 410, no such host),
 * "soft-dead" (answers, but reads as dead), "blocked" (turned away or shown a bot check),
 * "moved" (ends on another site), "unreachable" (no answer or an error status) or "script-only"
 * (a 200 with almost no text). `error` is the fetch failure's code when no response came; `html`
 * is missing when the answer isn't a page (a PDF, an image).
 *
 * @param {{ url: string, status?: number, finalUrl?: string, html?: string,
 *   headers?: Record<string, string | null | undefined>, error?: string }} response
 */
export function classify({ url, status, finalUrl, html, headers = {}, error }) {
	if (error === "INVALID_URL") return { kind: "dead", note: "not a valid address" }
	if (error) {
		return error === "ENOTFOUND"
			? { kind: "dead", note: "host not found" }
			: { kind: "unreachable", note: error }
	}
	const page = readPage(html ?? "")
	const title = page.title.toLowerCase()
	if (status === 401 || status === 403 || status === 429)
		return { kind: "blocked", note: String(status) }
	if (
		(status === 202 && page.text.length < SCRIPT_ONLY_CHARS) ||
		CHALLENGE_HEADERS.some((name) => headers[name]) ||
		CHALLENGE.some((re) => re.test(title))
	) {
		return { kind: "blocked", note: `${status}, a bot check` }
	}
	if (status === 404 || status === 410) return { kind: "dead", note: String(status) }
	if (status < 200 || status >= 300) return { kind: "unreachable", note: String(status) }

	let from
	let to
	try {
		from = new URL(url)
		to = new URL(finalUrl ?? url)
	} catch {
		return { kind: "dead", note: "not a valid address" }
	}
	// Reads as dead first, wherever it ended, so a redirect to another site's not-found page fails.
	if (from.pathname.length > 1 && to.pathname === "/") {
		return { kind: "soft-dead", note: `redirects to the home page ${to.href}` }
	}
	if (/\/(404|not-found)\/?$/.test(to.pathname))
		return { kind: "soft-dead", note: `redirects to ${to.href}` }
	const lead = `${title} ${page.heading.toLowerCase()}`
	const text = page.text.toLowerCase()
	const short = page.text.length < SHORT_PAGE_CHARS
	if (
		html !== undefined &&
		(/\b404\b/.test(lead) || NOT_FOUND.some((re) => re.test(lead) || (short && re.test(text))))
	) {
		const shown = page.title || page.heading || page.text.slice(0, 80)
		return { kind: "soft-dead", note: `${status}, reads "${shown.slice(0, 80)}"` }
	}
	if (bareHost(to) !== bareHost(from)) return { kind: "moved", note: `ends on ${to.href}` }
	if (html === undefined) return { kind: "ok", note: `${status}, not a page` }
	if (page.text.length < SCRIPT_ONLY_CHARS)
		return { kind: "script-only", note: `${page.text.length} characters` }
	return { kind: "ok", note: String(status) }
}

/** Says what it is, in fetch and in the browser alike. */
const UA = "rookdex-link-check (+https://github.com/rookdex/rookdex)"

/** The pause between two requests to the same host. */
const HOST_PAUSE_MS = 1000

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One GET with redirects followed. A 5xx, a dropped connection or a missing host gets a second
 *  try; a 429 waits for its Retry-After (or 5 s, then 10 s) and tries again, twice at most. */
async function load(url) {
	try {
		new URL(url)
	} catch {
		return { url, error: "INVALID_URL" }
	}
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
			if (response.status >= 500 && attempt === 0) {
				await wait(3000)
				continue
			}
			const headers = Object.fromEntries(
				CHALLENGE_HEADERS.map((name) => [name, response.headers.get(name)])
			)
			return { url, status: response.status, finalUrl: response.url, html, headers }
		} catch (error) {
			failure = error.cause?.code ?? error.name
			if (attempt >= 1) return { url, error: failure }
			await wait(2000)
		}
	}
	return { url, error: failure ?? "no answer" }
}

/** The page after its scripts have run, for a plain 200 that came with almost no text. */
async function render(browser, url) {
	let page
	try {
		page = await browser.newPage({ userAgent: UA, locale: "en-US" })
		const response = await page.goto(url, { waitUntil: "load", timeout: 30_000 })
		await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {})
		return {
			url,
			status: response?.status() ?? 0,
			finalUrl: page.url(),
			html: await page.content(),
			headers: await response?.allHeaders(),
		}
	} catch (error) {
		return { url, error: error.name }
	} finally {
		await page?.close()
	}
}

/** Runs `task` over `items`, at most `total` at once and one at a time against each host (with or
 *  without www.), at least HOST_PAUSE_MS after the last request to it ended. A task that throws
 *  counts as unreachable. */
async function pool(items, task, total = 8) {
	const hostOf = (item) => {
		try {
			return bareHost(new URL(item))
		} catch {
			return item
		}
	}
	const busy = new Set()
	const lastEnd = new Map()
	const queue = [...items]
	const results = []
	const ready = (item) => {
		const host = hostOf(item)
		return !busy.has(host) && Date.now() - (lastEnd.get(host) ?? 0) >= HOST_PAUSE_MS
	}
	const next = async () => {
		while (queue.length > 0) {
			const index = queue.findIndex(ready)
			if (index === -1) {
				await wait(50)
				continue
			}
			const [item] = queue.splice(index, 1)
			const host = hostOf(item)
			busy.add(host)
			try {
				results.push(await task(item))
			} catch (error) {
				results.push({ url: item, kind: "unreachable", note: String(error) })
			}
			lastEnd.set(host, Date.now())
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
		process.exitCode = 2
		return
	}
	// Offline, every host would read as missing and every link as dead.
	if (!(await lookup("github.com").catch(() => null))) {
		console.error("No network: github.com doesn't resolve, so no link can be checked.")
		process.exitCode = 2
		return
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

	// A plain 200 with almost no text builds its page by script, so it is read again after it runs.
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
		["moved", "Ends on another site (read by hand)"],
		["unreachable", "No answer or an error status (read by hand)"],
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
	process.exitCode = failing > 0 ? 1 : 0
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]))
	await main()
