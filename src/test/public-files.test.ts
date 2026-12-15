import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { SHORTCUT_PATHS } from "../model/tabs"

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")

/** Crawlers that collect pages to train AI models, spelled the way each operator documents them. */
const TRAINING_CRAWLERS = [
	"GPTBot",
	"ClaudeBot",
	"Applebot-Extended",
	"meta-externalagent",
	"Amazonbot",
	"MistralAI-Training",
	// Common Crawl calls itself an open web corpus. It is here because that corpus is training data.
	"CCBot",
	// The shared "no AI training" preference token. A wildcard group does not match it.
	"__usage_ai-training",
]

/** Search engines and the fetchers that answer a question and link back. No group may name them.
 *  Google-Extended is here on purpose: blocking it also stops Gemini from grounding answers in
 *  the site. */
const WELCOME_CRAWLERS = [
	"Googlebot",
	"Bingbot",
	"Applebot",
	"Google-Extended",
	"OAI-SearchBot",
	"ChatGPT-User",
	"Claude-SearchBot",
	"Claude-User",
	"PerplexityBot",
]

/** The groups of a robots.txt: the user agents each one names and the rules they share. */
function robotsGroups(text: string) {
	const groups: { agents: string[]; rules: string[] }[] = []
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/#.*$/, "").trim()
		const agent = /^user-agent:\s*(.+)$/i.exec(line)?.[1]
		const last = groups.at(-1)
		if (agent) {
			// A user-agent line after a rule starts the next group; before one, it joins the group.
			if (last && last.rules.length === 0) last.agents.push(agent.toLowerCase())
			else groups.push({ agents: [agent.toLowerCase()], rules: [] })
		} else if (/^(allow|disallow):/i.test(line)) {
			last?.rules.push(line)
		}
	}
	return groups
}

describe("crawler files (SEO spec §4.3, §4.6)", () => {
	// A crawler follows every group that names it, so the rules of all of them count.
	const groupsFor = (agent: string) =>
		robotsGroups(read("public/robots.txt")).filter((group) =>
			group.agents.includes(agent.toLowerCase())
		)
	const rulesFor = (agent: string) => groupsFor(agent).flatMap((group) => group.rules)

	it("robots.txt allows every crawler it does not name and names the sitemap", () => {
		expect(rulesFor("*")).toEqual(["Allow: /"])
		const lines = read("public/robots.txt").split(/\r?\n/)
		expect(lines).toContain("Sitemap: https://rookdex.app/sitemap.xml")
	})

	it.each(TRAINING_CRAWLERS)("robots.txt asks the training crawler %s to stay out", (agent) => {
		expect(rulesFor(agent)).toEqual(["Disallow: /"])
	})

	it.each(WELCOME_CRAWLERS)("robots.txt leaves %s to the wildcard group", (agent) => {
		expect(groupsFor(agent)).toEqual([])
	})

	it("the IndexNow key is 32 lowercase hex characters and nothing else", () => {
		expect(read("public/indexnow-key.txt")).toMatch(/^[a-f0-9]{32}$/)
	})

	it("keeps line-ending conversion off the key file", () => {
		expect(read(".gitattributes").split(/\r?\n/)).toContain("public/indexnow-key.txt -text")
	})
})

describe("hosts and deploy (SEO spec §4.5, §4.6)", () => {
	it("turns the workers.dev mirror off but keeps version previews", () => {
		// Every comment in wrangler.jsonc sits on its own line; parsing catches a duplicate key or a
		// lost brace that a regex would miss.
		const config = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""))
		expect(config.workers_dev).toBe(false)
		expect(config.preview_urls).toBe(true)
		expect(config.assets.not_found_handling).toBe("404-page")
	})

	it("caches the hashed seed chunks like the hashed build assets", () => {
		const lines = read("public/_headers").split(/\r?\n/)
		const astro = lines.indexOf("/_astro/*")
		const data = lines.indexOf("/data/*")
		expect(data).toBeGreaterThanOrEqual(0)
		expect(lines[data + 1].trim()).toBe(lines[astro + 1].trim())
	})

	it("keeps the seed index and chunks out of search with a noindex header (spoiler switch spec §6)", () => {
		const lines = read("public/_headers").split(/\r?\n/)
		const data = lines.indexOf("/data/*")
		expect(data).toBeGreaterThanOrEqual(0)
		const block: string[] = []
		for (let i = data + 1; i < lines.length && lines[i].startsWith(" "); i++)
			block.push(lines[i].trim())
		expect(block).toContain("X-Robots-Tag: noindex")
	})

	it("deletes any cached Network Error Logging policy on every response (W3C NEL 4.2 step 8)", () => {
		const lines = read("public/_headers").split(/\r?\n/)
		const all = lines.indexOf("/*")
		expect(all).toBeGreaterThanOrEqual(0)
		const block: string[] = []
		for (let i = all + 1; i < lines.length && lines[i].startsWith(" "); i++)
			block.push(lines[i].trim())
		expect(block).toContain('NEL: {"max_age":0}')
	})

	it("sends noindex on every workers.dev host", () => {
		const lines = read("public/_headers").split(/\r?\n/)
		const host = lines.indexOf("https://:version.:subdomain.workers.dev/*")
		expect(host).toBeGreaterThanOrEqual(0)
		expect(lines[host + 1].trim()).toBe("X-Robots-Tag: noindex")
	})

	it("deploys only from main, and the IndexNow ping can't fail the deploy", () => {
		const workflow = read(".github/workflows/deploy.yml").replace(/\r\n/g, "\n")
		const job = workflow.slice(workflow.indexOf("\n  deploy:\n"))
		// The guard sits on the job, not a step, and is the whole condition: nothing ORed onto it can
		// reopen production to other branches. The ping runs after the deploy it announces.
		expect(job.split("\n    steps:")[0]).toContain("\n    if: github.ref == 'refs/heads/main'\n")
		expect(job.indexOf("- name: Ping IndexNow")).toBeGreaterThan(job.indexOf("- name: Deploy"))
		const ping = workflow.slice(workflow.indexOf("- name: Ping IndexNow"))
		expect(ping).toContain("continue-on-error: true")
		expect(ping).toContain("timeout-minutes: 2")
		expect(ping).not.toContain("--fail")
		expect(ping).not.toContain("secrets.")
	})

	it("rebuilds on 1 January, and a run on another branch can't replace a waiting main deploy", () => {
		const workflow = read(".github/workflows/deploy.yml").replace(/\r\n/g, "\n")
		// News dates and the footer read the year at build time (news.astro, Footer.astro).
		const triggers = workflow.slice(workflow.indexOf("\non:\n"), workflow.indexOf("\npermissions:"))
		expect(triggers).toContain('\n  schedule:\n    - cron: "17 0 1-3 1 *"\n')
		// Main runs queue behind each other and are never cancelled halfway; other refs queue apart.
		const group =
			// biome-ignore lint/suspicious/noTemplateCurlyInString: a literal GitHub Actions expression
			"${{ github.ref == 'refs/heads/main' && 'deploy-production' || format('deploy-{0}', github.ref) }}"
		expect(workflow).toContain(`\nconcurrency:\n  group: ${group}\n  cancel-in-progress: false\n`)
	})

	it("runs Ward's CI job, ci.yml and the deploy on one Node major", () => {
		const majors = ["ward", "ci", "deploy"].flatMap((name) =>
			[...read(`.github/workflows/${name}.yml`).matchAll(/node-version:\s*"?(\d+)"?/g)].map(
				(match) => match[1]
			)
		)
		expect(majors.length).toBeGreaterThanOrEqual(6)
		expect(new Set(majors).size).toBe(1)
	})
})

// Dependabot's cooldown has no semver keys for these ecosystems (docs:
// dependabot-options-reference, "cooldown"), and a config with one is rejected. Ward's template
// test keeps the same list.
const NO_SEMVER_COOLDOWN = new Set(["github-actions", "docker"])

describe("Dependabot config", () => {
	it("keeps the semver cooldown keys out of entries that do not support them", () => {
		const entries = read(".github/dependabot.yml")
			.split(/^ {2}- package-ecosystem: /m)
			.slice(1)
			.map((block) => ({ ecosystem: block.split(/[\s#]/)[0], block }))
		const checked = entries.filter(({ ecosystem }) => NO_SEMVER_COOLDOWN.has(ecosystem))
		expect(checked.map(({ ecosystem }) => ecosystem)).toContain("github-actions")
		for (const { ecosystem, block } of checked) {
			expect(block, ecosystem).not.toMatch(/^\s+semver-(major|minor|patch)-days:/m)
		}
	})
})

interface ManifestIcon {
	src: string
	sizes: string
	type: string
	purpose?: string
}

interface ManifestShortcut {
	name: string
	short_name: string
	url: string
	icons: ManifestIcon[]
}

const manifest = JSON.parse(read("public/manifest.webmanifest"))

/** Width and height from a PNG's IHDR chunk, and whether it has an alpha channel (color type 6). */
function pngHeader(path: string) {
	const bytes = readFileSync(new URL(`../../${path}`, import.meta.url))
	expect(bytes.subarray(1, 4).toString("latin1"), path).toBe("PNG")
	return { size: `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, alpha: bytes[25] === 6 }
}

describe("manifest (locale spec §6.5)", () => {
	it("starts the installed app at the root and keeps its identity", () => {
		expect(manifest.start_url).toBe("/")
		expect(manifest.id).toBe("/")
	})

	it("names only icon files that exist, at the size it gives for them", () => {
		const shortcuts: ManifestShortcut[] = manifest.shortcuts ?? []
		const icons: ManifestIcon[] = [...manifest.icons, ...shortcuts.flatMap((s) => s.icons)]
		for (const icon of icons) {
			expect(icon.type, icon.src).toBe("image/png")
			expect(pngHeader(`public${icon.src}`).size, icon.src).toBe(icon.sizes)
		}
	})

	it("has one monochrome icon with an alpha channel, large enough for Bubblewrap", () => {
		const monochrome = (manifest.icons as ManifestIcon[]).filter((i) => i.purpose === "monochrome")
		expect(monochrome).toHaveLength(1)
		expect(pngHeader(`public${monochrome[0].src}`).alpha).toBe(true)
		// Bubblewrap takes a monochrome icon from 48 px (TwaManifest.ts, MIN_NOTIFICATION_ICON_SIZE).
		expect(Number.parseInt(monochrome[0].sizes, 10)).toBeGreaterThanOrEqual(48)
	})
})

describe("manifest app shortcuts", () => {
	const shortcuts: ManifestShortcut[] = manifest.shortcuts ?? []
	const en = JSON.parse(read("src/locales/en.json"))

	it("has one shortcut per shortcut path, in order, named like the English tab or Menu row", () => {
		expect(shortcuts.map((s) => s.url)).toEqual(SHORTCUT_PATHS.map(({ id }) => `/?tab=${id}`))
		expect(shortcuts.map((s) => s.name)).toEqual(SHORTCUT_PATHS.map(({ id }) => en[`nav.${id}`]))
		// Android's launcher shows three or four, and its menu fits about ten characters a label.
		expect(shortcuts.length).toBeLessThanOrEqual(4)
		for (const shortcut of shortcuts) {
			expect(shortcut.short_name, shortcut.url).toBe(shortcut.name)
			expect(shortcut.name.length, shortcut.name).toBeLessThanOrEqual(10)
		}
	})

	it("stays inside the manifest's scope, on the root page that resolves the language", () => {
		for (const { url } of shortcuts) {
			const resolved = new URL(url, "https://rookdex.app/manifest.webmanifest")
			expect(resolved.origin, url).toBe("https://rookdex.app")
			expect(resolved.pathname, url).toBe(manifest.start_url)
		}
	})

	it("points every shortcut at a page that exists", () => {
		for (const { id, path } of SHORTCUT_PATHS) {
			const page = `src/pages/[locale]/${path}`
			const found = [`${page}.astro`, `${page}/index.astro`].some((file) =>
				existsSync(new URL(`../../${file}`, import.meta.url))
			)
			expect(found, id).toBe(true)
		}
	})

	it("gives each shortcut a 96 and a 192 px icon, purpose any", () => {
		for (const shortcut of shortcuts) {
			// ShortcutInfo.ts drops a shortcut with no icon of 96 px or more (MIN_SHORTCUT_ICON_SIZE).
			expect(
				shortcut.icons.map((icon) => icon.sizes),
				shortcut.name
			).toEqual(["96x96", "192x192"])
			// A monochrome shortcut icon would be tinted with theme_color, which is black here.
			for (const icon of shortcut.icons) expect(icon.purpose, icon.src).toBeUndefined()
		}
	})
})
