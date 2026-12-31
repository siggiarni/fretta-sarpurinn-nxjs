@AGENTS.md

# Frétta sarpurinn

An Icelandic news aggregator. It fetches RSS feeds from Icelandic news sites and
shows one merged list, newest first: a colored source badge, the headline
linking to the article, and the publish time. Plain CSS, no Tailwind.

Live at https://fretta-sarpurinn-nxjs.vercel.app. The repo is
`siggiarni/fretta-sarpurinn-nxjs` on GitHub.

## Commands

- `npm run dev` — local dev server
- `npm test` — unit tests (Vitest, fake feed responses, no network, under a second)
- `npm run test:feeds` — live check that every real feed responds with recent articles (needs internet)
- `npm run lint` — ESLint
- `npm run build` — production build; also type-checks, test files included

Run `npm test` and `npm run lint` before committing. Vercel runs only the build,
not the tests.

## Layout

- `lib/feeds.ts` — the feed list (`name`, `url`, `slug`, optional `lang`)
- `lib/rss.ts` — fetch, retry, parse, filter, de-duplicate, merge and cache
- `lib/format-date.ts` — `dd.MM.yyyy HH:mm` in Icelandic time
- `lib/cdn-cache.ts` — how long Vercel's CDN may keep the page
- `app/route.tsx` — the page, sent as plain HTML with inline CSS and no JavaScript
- `app/article-list.tsx` — the error box and the news list
- `app/globals.css` — all styles, including the per-source badge colors; inlined by `app/route.tsx`
- `app/icon.svg`, `app/apple-icon.png` — favicon and Apple touch icon
- `app/rss-icon.tsx` — header icon, an inline copy of the RSS symbol using `currentColor`
- `*.test.ts` next to the code; `*.live.test.ts` runs only with `npm run test:feeds`

## Adding a feed

1. Check the feed URL works with the app's User-Agent (see `USER_AGENT` in
   `lib/rss.ts`) and parses with `rss-parser`. Sites behind Cloudflare may
   still work; test before giving up, but see "Feed etiquette" below.
2. Add `{ name, url, slug }` to `lib/feeds.ts`. The slug is a lowercase ASCII
   CSS class name (e.g. `baendabladid` for Bændablaðið).
   If the headlines aren't in Icelandic, also set `lang` (e.g. `lang: "en"`,
   as for Grapevine) so screen readers pronounce them correctly.
3. Add `.badge.<slug> { --badge-bg-color: #...; }` in `app/globals.css`. Text is
   white by default; check contrast is at least 4.5:1, or set
   `--badge-color: #000;` for light backgrounds.
4. Run `npm run test:feeds` and `npm run build`.

## How the feed fetching works (lib/rss.ts)

- 10 newest articles per feed (`MAX_PER_FEED`), no overall cap.
- 10 s timeout per attempt, covering headers and body; one retry after 1 s on
  a 5xx, timeout or network error, including a failure while the body
  downloads. 4xx errors are not retried.
- Links are resolved against the feed URL; only `http(s)` links are kept.
- Duplicate links are removed within each feed and across feeds (newest copy wins).
- A failed feed is listed in the error box on the page; the others still show.
- Results are cached with `"use cache: remote"` (shared between server instances) +
  `cacheLife({ revalidate: 240, expire: 300 })`: a list older than 5 minutes is
  never served; the next visitor waits for fresh feeds, so opening the site
  shows the latest news without a reload. A visit when the list is 4-5 minutes
  old gets the cached copy and refreshes it in the background. Feeds are only
  fetched when someone visits. `expire` must be longer than `revalidate`.
- The page is rendered at request time (`connection()`), not prerendered.
  When a prerendered page expires, Vercel serves the copy built at deploy time
  first, so visitors saw old news. `next start` doesn't do this; check caching
  changes on a Vercel deploy.
- Vercel's CDN keeps the finished page for the rest of the list's lifetime
  (`Vercel-CDN-Cache-Control`), so the 5-minute limit still holds.
- If the list isn't ready within 200 ms (feeds are being fetched), the header and
  a loading message are sent first and the list follows in the same response.
  That response isn't kept in the CDN.
- If a feed failed with a 5xx, timeout or network error, `revalidate` is 120
  instead of 240, so all feeds are fetched again after 2 minutes. Lasting
  failures (4xx, or a response that isn't a feed) keep the normal 240, so one
  broken feed doesn't make the app poll every site more often.

## Next.js gotchas

This is Next.js 16 with `cacheComponents: true` (see AGENTS.md: read the docs
in `node_modules/next/dist/docs/` before writing Next.js code).

- Route segment `export const revalidate` breaks the build under
  `cacheComponents`. Use `"use cache"` and `cacheLife` instead.
- The page is a route handler, not `page.tsx`, because a page always ships
  React's JavaScript, which this site doesn't need. Client components therefore
  don't work on it, and metadata tags are written by hand in `app/route.tsx`.
- Icons use the file conventions: `favicon` must be `.ico`, so an SVG favicon is
  `app/icon.svg`. Other files in `app/` are not served.
- If the RSS icon changes, update both `app/icon.svg` and the path in
  `app/rss-icon.tsx`.
- Async Server Components can't be unit-tested with Vitest; keep logic in
  `lib/` and test it there.

## Git workflow

- Make changes on a new branch, never directly on `main`.
- Don't commit or push unless explicitly asked.
- "Commit and push" means: commit on the branch, fast-forward merge into
  `main`, push `main`, then delete the local branch.
- Ask before deleting branches on GitHub.
- `package-lock.json` is tracked (the `.gitignore` has an exception for it).

## Feed etiquette

The app identifies itself honestly with its own User-Agent. Never make it
pretend to be a browser or otherwise get around a site's bot protection. If a
site blocks the app, leave the feed out. Viðskiptablaðið and Víkurfréttir are
missing for this reason.

## Deployment

Vercel deploys `main` automatically and makes a preview deploy for each pushed
branch. Functions run in Dublin (`dub1`, set in `vercel.json`).
