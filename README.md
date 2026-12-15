![Rookdex: the open-source GTA VI companion](public/og.png)

# Rookdex

Leonida is open, and you'll want somewhere to keep score. Rookdex gives you a tracker, a dashboard and a straight answer on what's actually confirmed.

**[Open rookdex.app](https://rookdex.app)** · English and Norsk · free · no account

<a href="https://rookdex.app"><img src="docs/readme/screens.png" alt="Rookdex on desktop and phone: the tracker with search and progress per category, the dashboard with overall progress and what's next, and the Dex wildlife page." width="100%"></a>

## <img src="docs/readme/map.svg" width="22" height="22" alt=""> What you get

- **A tracker** with over 200 vehicles, places, animals, activities and collectibles. Search by name or type, filter by category and group, hide what you've found. Spot a gator, tick a box, watch the bar fill up.
- **A dashboard.** The home page shows your overall progress, the category you're closest to finishing, what's next, your finds by day and the latest news.
- **The Dex.** Every vehicle, place, animal, activity and collectible on one page per category, each with its status and a link to the trailer or report that shows it. Search the whole Dex from its front page.
- **Confirmed or expected, with sources.** Every item shows its status and where it comes from. The News page keeps what Rockstar and Take-Two have confirmed apart from rumors, so you can tell a trailer frame from somebody's cousin's friend. Beside the news, one panel points newcomers to guides for their first days and another links Rockstar's official channels.
- **Two short guides.** Before you start covers editions, the download and what your purchase includes. Your first hour covers what to check, claim and skip when you start playing.

<img src="docs/readme/launch.png" alt="The same Dashboard tab on a phone twice. On 13.11.2026 it shows the launch countdown: 6 days to go, 05 days, 09 hours, 36 minutes. On 02.12.2026 it shows the dashboard: 4 % overall, closest category Vehicles, day 13 since launch and what's next." width="100%">

Before launch, the home page counted down to midnight on 19 November in your own time zone. At midnight your device's clock turned it into the dashboard, with no update to install. Both shots are real captures from 13.11 and 02.12.

## <img src="docs/readme/save.svg" width="22" height="22" alt=""> Your save file stays with you

Your progress lives in your browser, not on a server. No account, no password, no "please verify your email". Install it to your home screen and it keeps working offline, even in a basement with zero bars. Sharing a console? Give each player their own profile. Switching phones? Export your profile and take it with you. Settings backs up every profile at once.

## <img src="docs/readme/print.svg" width="22" height="22" alt=""> The small print

Rookdex is an unofficial fan project. It is not affiliated with or endorsed by Rockstar Games or Take-Two Interactive. Confirmed means Rockstar has shown or said it, the game's Progress menu lists it, or two separate outlets report it. Expected means an earlier GTA had it. Rumors live on the News page, labeled as rumors.

<img src="docs/readme/stripe.svg" width="100%" height="8" alt="">

## <img src="docs/readme/hood.svg" width="22" height="22" alt=""> Under the hood

Astro 7 with React islands · TypeScript · Biome · Vitest · Playwright · Cloudflare Workers (static assets)

```bash
npm install
npm run dev
```

`npm run build` writes the site to `dist/`, and `npm run preview` serves that folder the way Cloudflare does. `npm test` runs the unit tests, `npm run test:smoke` runs the Playwright smoke tests against `dist/` (run `npm run build` first, and `npx playwright install chromium` after each Playwright update), and `npm run check` type-checks. `npm run check:links` loads every external link in the seed and the built pages and reads the page behind it, so a retired page that still answers 200 counts as dead (run `npm run build` first). Add part of a URL to check only the links that contain it. Pull requests from branches in this repo get a comment that links to their preview build. Merging to `main` deploys to https://rookdex.app through Cloudflare Workers static assets. Design specs and plans live in `docs/superpowers/`.

<details>
<summary>Brand files, README art and how to rebuild them</summary>

Colors and type are tokens in `src/styles/tokens.css`. Components read tokens and never write a color of their own. The mark is `public/icon.svg` (the app icon) and `src/components/Mark.astro` (in-page, token-colored). The social banner is rendered from `docs/brand/og.html` to `public/og.png`. The brand spec is `docs/superpowers/specs/2026-09-21-rookdex-brand-design.md`.

To rebuild the icons, run `npm run icons` for the PWA set and `npm run icons:favicon` for the favicon, which is generated separately from `assets/favicon-source.svg`. It is the same mark without the palm, which is noise at 16 px. `npm run icons:android` renders the monochrome mark (`assets/icon-monochrome.svg`, the mark as one flat shape) and the three app shortcut icons (`assets/shortcut-*.svg`). To rebuild the banner, run `node docs/brand/serve.mjs`, open `http://localhost:4400/docs/brand/og.html` and call `render()` in the browser console. It posts the canvas back to the server, which writes `public/og.png`. The Play feature graphic is rendered from `docs/brand/feature.html` to `docs/android/feature-graphic.jpg` the same way.

The README art lives in `docs/readme/`. To refresh the screenshot after a UI change, run `node docs/readme/capture.mjs`. It screenshots https://rookdex.app on a phone and a desktop viewport with headless Brave, places the shots into `docs/readme/screens.html` and writes `docs/readme/screens.png`. Set `BROWSER_PATH` to use another Chromium browser, or pass a base URL to capture a local preview. `docs/readme/launch.png` is composed from two Play screenshots instead, and `docs/readme/launch.html` says how to rebuild it.

</details>

## <img src="docs/readme/thanks.svg" width="22" height="22" alt=""> Thanks

Thanks to [@CozREV](https://github.com/CozREV), who sent screenshots of the game's 100% Completion checklist. The category model behind the tracker is checked against them.

## <img src="docs/readme/license.svg" width="22" height="22" alt=""> License

Code is MIT (see `LICENSE`; the brand files listed there are excluded). Guide text under `src/content/` is CC BY-SA 4.0.

The Rookdex name, mark and banner are not under the MIT license. Use them to link to or talk about Rookdex, not to present another project as Rookdex.

The GitHub mark in the footer comes from Octicons (MIT, © GitHub Inc.) and is used under GitHub's logo guidelines to link to this repository.
