import { describe, expect, it } from "vitest"
import { classify, pageUrls, readPage, SCRIPT_ONLY_CHARS, seedUrls } from "./check-links.mjs"

const filler = (n: number) => "word ".repeat(Math.ceil(n / 5)).slice(0, n)
const html = (title: string, body: string) =>
	`<!doctype html><html><head><title>${title}</title><script>var x = "page not found"</script></head><body>${body}</body></html>`

describe("seedUrls", () => {
	it("finds every http(s) string with the id of its nearest item", () => {
		const data = {
			id: "vehicles/root",
			sources: [{ url: "https://a.example/one", title: "One" }],
			items: [
				{ id: "vehicles/car", sources: [{ url: "https://b.example/two" }], note: "not a url" },
			],
		}
		expect(seedUrls(data, "src/seed/x.json")).toEqual([
			{ url: "https://a.example/one", where: "src/seed/x.json vehicles/root" },
			{ url: "https://b.example/two", where: "src/seed/x.json vehicles/car" },
		])
	})

	it("skips a retired item, which never ships its sources", () => {
		const data = {
			items: [
				{ id: "vehicles/gone", retired: true, sources: [{ url: "https://a.example/gone" }] },
				{ id: "vehicles/here", sources: [{ url: "https://a.example/here" }] },
			],
		}
		expect(seedUrls(data, "f.json").map((found) => found.url)).toEqual(["https://a.example/here"])
	})

	it("names only the file for a URL outside any item", () => {
		expect(seedUrls([{ url: "https://a.example/" }], "f.json")).toEqual([
			{ url: "https://a.example/", where: "f.json" },
		])
	})
})

describe("pageUrls", () => {
	it("keeps external links and skips same-site, relative, in-page and mailto links", () => {
		const page = [
			'<a href="https://github.com/rookdex/rookdex">src</a>',
			'<a href="https://rookdex.app/nb/">home</a>',
			'<a href="/en/tracker/">tracker</a>',
			'<a href="#main">skip</a>',
			'<a href="mailto:legal@rookdex.app">mail</a>',
			'<link rel="canonical" href="https://elsewhere.example/">',
		].join("")
		expect(pageUrls(page, "dist/en/index.html")).toEqual([
			{ url: "https://github.com/rookdex/rookdex", where: "dist/en/index.html" },
		])
	})
})

describe("readPage", () => {
	it("reads the title, the first heading and the text, without scripts or styles", () => {
		const page = readPage(
			html("A &amp; B", "<style>p{}</style><h1>Big <em>news</em></h1><p>Body&nbsp;text</p>")
		)
		expect(page).toEqual({ title: "A & B", heading: "Big news", text: "A & B Big news Body text" })
	})

	it("decodes an escaped entity once, never twice", () => {
		expect(readPage(html("Write &amp;#39; for an apostrophe", "")).title).toBe(
			"Write &#39; for an apostrophe"
		)
	})
})

describe("classify", () => {
	const url = "https://site.example/articles/one"
	const ok = (body: string, title = "An article") =>
		classify({ url, status: 200, finalUrl: url, html: html(title, body) })

	it("passes a page with its content", () => {
		expect(ok(`<h1>An article</h1><p>${filler(2000)}</p>`).kind).toBe("ok")
	})

	it("passes an answer that isn't a page", () => {
		expect(classify({ url, status: 200, finalUrl: url })).toEqual({
			kind: "ok",
			note: "200, not a page",
		})
	})

	it("fails a 404, a 410 and a missing host, and lists server errors and other failures apart", () => {
		expect(
			classify({ url, status: 404, finalUrl: url, html: html("404 Page Not Found", "") })
		).toEqual({
			kind: "dead",
			note: "404",
		})
		expect(classify({ url, status: 410, finalUrl: url, html: "" }).kind).toBe("dead")
		expect(classify({ url, error: "ENOTFOUND" }).kind).toBe("dead")
		for (const status of [500, 503, 999]) {
			expect(
				classify({ url, status, finalUrl: url, html: html("Service Unavailable", "") })
			).toEqual({
				kind: "unreachable",
				note: String(status),
			})
		}
		expect(classify({ url, error: "ERR_HTTP2_STREAM_ERROR" })).toEqual({
			kind: "unreachable",
			note: "ERR_HTTP2_STREAM_ERROR",
		})
	})

	it("reads a retired page that still answers 200 as dead (the old Chrome privacy notice)", () => {
		const retired = ok(
			"<p>The Chrome Privacy Notice is no longer available. Your personal information will continue to be used and protected.</p>",
			"Chrome Browser Privacy Policy - Google Chrome"
		)
		expect(retired.kind).toBe("soft-dead")
		expect(retired.note).toContain("Chrome Browser Privacy Policy")
	})

	it("trusts a long page's body, and reads only its title and heading for a not-found phrase", () => {
		expect(
			ok(`<p>${filler(2000)} the item is no longer available in stores ${filler(200)}</p>`).kind
		).toBe("ok")
		expect(ok(`<h1>Page not found</h1><p>${filler(2000)}</p>`).kind).toBe("soft-dead")
	})

	it("counts 404 only in the title or heading, so a number in a short page passes", () => {
		expect(ok(`<p>The trailer passed 404 million views. ${filler(400)}</p>`).kind).toBe("ok")
		expect(ok(`<p>${filler(2000)}</p>`, "Error 404").kind).toBe("soft-dead")
	})

	it("matches curly apostrophes as straight ones", () => {
		expect(
			ok(`<p>${filler(2000)}</p>`, "Sorry, the page you’re looking for doesn’t exist").kind
		).toBe("soft-dead")
		expect(ok(`<h1>This page doesn&#x27;t exist</h1><p>${filler(2000)}</p>`).kind).toBe("soft-dead")
	})

	it("ignores a not-found phrase inside a script", () => {
		expect(ok(`<p>${filler(400)}</p>`).kind).toBe("ok")
	})

	it("reads a redirect to the home page or a 404 path as dead", () => {
		const home = classify({
			url,
			status: 200,
			finalUrl: "https://www.site.example/",
			html: html("Home", filler(3000)),
		})
		expect(home.kind).toBe("soft-dead")
		const notFound = classify({
			url,
			status: 200,
			finalUrl: "https://site.example/404",
			html: html("Help", filler(3000)),
		})
		expect(notFound.kind).toBe("soft-dead")
		const root = classify({
			url: "https://site.example/",
			status: 200,
			finalUrl: "https://site.example/",
			html: html("Home", filler(3000)),
		})
		expect(root.kind).toBe("ok")
	})

	it("lists a page that ends on another site apart, with where it went", () => {
		const consent = classify({
			url: "https://www.youtube.com/watch?v=x",
			status: 200,
			finalUrl: "https://consent.youtube.com/m?continue=x",
			html: html("Before you continue to YouTube", filler(3000)),
		})
		expect(consent).toEqual({
			kind: "moved",
			note: "ends on https://consent.youtube.com/m?continue=x",
		})
	})

	it("lists turned-away requests and challenge pages as blocked", () => {
		for (const status of [401, 403, 429])
			expect(classify({ url, status, finalUrl: url, html: "" }).kind).toBe("blocked")
		expect(
			classify({ url, status: 503, finalUrl: url, html: html("Just a moment...", "") }).kind
		).toBe("blocked")
	})

	it("lists a bot check that answers 200 or 202 as blocked, so it is never opened in a browser", () => {
		expect(classify({ url, status: 202, finalUrl: url, html: html("", "") }).kind).toBe("blocked")
		const waf = classify({
			url,
			status: 200,
			finalUrl: url,
			html: html("", ""),
			headers: { "x-amzn-waf-action": "challenge" },
		})
		expect(waf.kind).toBe("blocked")
		const cloudflare = classify({
			url,
			status: 200,
			finalUrl: url,
			html: html("", ""),
			headers: { "cf-mitigated": "challenge" },
		})
		expect(cloudflare.kind).toBe("blocked")
	})

	it("fails a redirect to another site's not-found page, and an address that can't be parsed", () => {
		const elsewhere = classify({
			url,
			status: 200,
			finalUrl: "https://new.example/not-found",
			html: html("Page not found", filler(3000)),
		})
		expect(elsewhere.kind).toBe("soft-dead")
		expect(classify({ url: "https://exa mple.com", error: "INVALID_URL" })).toEqual({
			kind: "dead",
			note: "not a valid address",
		})
	})

	it("reads a short page whose text says 404 beside not found as dead", () => {
		expect(ok(`<h2>404</h2><p>Not found. ${filler(250)}</p>`, "Example Site").kind).toBe(
			"soft-dead"
		)
	})

	it("reads a removed video or post as dead", () => {
		expect(ok(`<h1>This video isn’t available anymore</h1><p>${filler(2000)}</p>`).kind).toBe(
			"soft-dead"
		)
		expect(ok(`<h1>This page doesn&#x2019;t exist</h1><p>${filler(2000)}</p>`).kind).toBe(
			"soft-dead"
		)
	})

	it("passes a 202 that comes with the page, and lists a file that ends on another site", () => {
		expect(
			classify({ url, status: 202, finalUrl: url, html: html("An article", filler(2000)) }).kind
		).toBe("ok")
		const file = classify({
			url: "https://a.example/report.pdf",
			status: 200,
			finalUrl: "https://cdn.other.example/unrelated.pdf",
		})
		expect(file.kind).toBe("moved")
	})

	it("lists a page with almost no text as built by script", () => {
		expect(ok(filler(SCRIPT_ONLY_CHARS - 50), "").kind).toBe("script-only")
	})
})
