# SEO and AI discoverability

What the site does so search engines and AI assistants can find and quote it, and the account steps that only
the owner can do. Written after the 2026-10-17 audit.

## What the code does

- **Titles, H1s, descriptions.** Each page states its own, led by the query terms ("WoW Forever Talent
  Calculator"). Titles may say "WoW Forever"; body copy keeps "WoW: Forever". Descriptions are 120 to 160
  characters; `web/src/app/metadata.test.ts` checks every static route. Use `pageMetadata()` from
  `web/src/lib/seo.ts` for a new page: a page's `openGraph`, `twitter` and `alternates` replace the layout's, so
  each page must state them in full.
- **Social cards.** `/opengraph-image` for the site; text-only cards for the talent class pages, raid, map and
  changes, and for every database entity page: name, type and the installs line on item, NPC and quest pages, name,
  type and up to three of the page's facts on the others (`web/src/app/database/share-image.ts`). An unknown id is a
  404 there too (`web/src/lib/og-card.tsx`). No Blizzard art.
- **Structured data.** All of it is built in `web/src/lib/jsonld.ts` from the values the page shows. No ratings,
  no `license` on game data, no game build as `softwareVersion`, no FAQPage, Person or speakable. The Dataset on
  /database appears only once uploads exist.
- **Breadcrumbs.** `web/src/components/Breadcrumbs.tsx` (in the layout) draws the trail and its BreadcrumbList
  from `web/src/lib/breadcrumbs.ts`. /tools is not a page, so no trail links it.
- **Answer blocks.** Counted from the data files: talent points and tree facts (`web/src/lib/talents/facts.ts`),
  raid buffs that need a talent (`web/src/lib/raid-facts.ts`), the latest build line
  (`web/src/lib/changes-facts.ts`). /wow-forever quotes Blizzard's launch sentence from
  `web/src/data/wow-forever.ts`; when you re-read the source, update `checkedOn` there.
- **llms.txt and llms-full.txt** are route handlers built from the tool catalog, the MCP tool list in
  `web/src/lib/docs/connect-data.ts` and the changes data. A test fails if an MCP tool registered in
  `kb/src/mcp-server.ts` is missing from either.
- **Sitemap.** `/sitemap.xml` is rendered per request from `web/src/lib/site-sitemap.ts`. It lists the static
  pages (including `/chat`), the addon pages (`/addon`, `/addons`, its hubs and one profile per owner-approved
  addon in `web/src/data/addon-repos.ts`), the talent, profession, class, item category, zone, dungeon, raid,
  completion, ranking, guild family, wiki, news, guide, docs and reviewed blue post pages. Since #906 it answers 503
  (uncached, like the database sitemap) while the item names, the world facts, the instance sightings or the ranking
  weeks cannot be read, so a crawler keeps its last copy instead of a shorter list the CDN would hold for an hour.
  `lastModified` only where one is known: newest change entry for /changes, the build extraction date for the
  talent, raid, map, item category, legacy and profession pages, the checked-on date for /wow-forever, the review
  date for guides, blue posts and wiki pages.
- **robots.txt.** `web/public/robots.txt` is served as is (there is no `robots.ts`). Three rule groups: every
  agent may read everything except `/database/items?*` and `/database/items/*?*`, so the named category and subclass
  pages are crawled and the filter permutations are not; a lone `?page=N` stays open (`Allow` lines one character
  shorter than the `&*` Disallows that close a page number combined with a filter), because each later page is its
  own canonical; the training crawlers (GPTBot, ClaudeBot, CCBot,
  Bytespider, Amazonbot, Meta-ExternalAgent, Google-Extended, Applebot-Extended) are disallowed everywhere,
  matching the Cloudflare training policy, while AI search and user-requested fetches (OAI-SearchBot, ChatGPT-User,
  Claude-SearchBot, Claude-User, PerplexityBot) follow the public rules; and `Mediapartners-Google`, the AdSense
  crawler, is kept off `/lore`, where no ads run. The file names the four sitemaps.
- **PerplexityBot is slowed, not blocked (#2175).** The Worker serves it about 20 requests a minute across the whole
  site (`web/src/lib/crawler-limit.ts`; Cloudflare counts per location and approximately) and answers the rest with
  a `429` and `Retry-After: 60`. `/robots.txt` is never limited. No other crawler is, and neither is
  `Perplexity-User`, which fetches a page because a person asked for it.
- **Database sitemap.** `/database-sitemap.xml` indexes chunks of up to 40,000 item, NPC, quest, object,
  vendor and spell detail pages; a spell is listed when the files name it and relate it to something or place it in
  a talent tree. It lists a page by the same function its robots metadata calls
  (`web/src/lib/indexable.ts`), so it never lists a noindex page. It answers 503 when upload storage cannot be
  read. A plain list's later pages (`?page=2`) are their own canonical; filters, sorts and name searches stay
  noindex. An item category page is indexed once half the rows it shows have a name; named rows come first.
- **Unknown ids** under /database (no client-layer row and no upload mentions them) are a 404, not an empty page.
- **Guides** (`/guides/<slug>`) are indexed, and listed in the sitemap dated by their review, only while published,
  reviewed, with 150 words of their own and neither stale nor broken (`guideIndexable` in
  `web/src/lib/guide-freshness.ts`, the rule the page's robots use too). A filtered list on /guides is noindex. A
  class hub is indexed, and listed, once it lists a published guide.
- **Lore archive.** The Warcraft Wiki copies stay readable, linked to their originals, but say `noindex, follow`
  and are in no sitemap (owner decision, 2026-10-20), except the copies about something in WoW: Forever (owner
  decision, 2026-11-10): an NPC, item or quest copy whose name is exactly the one name players agreed on for that
  kind, the page that links its database page under "In the Forever database". Those say index when they pass the
  length rule and are listed in `/lore-sitemap.xml` (`web/src/lib/lore-forever.ts`; the page and the sitemap ask the
  same `loreIndexable`). /lore, its browse pages and /lore/coverage stay indexed.
- **www.** `www.everloot.app` answers 301 to the same path and query on `everloot.app` (`web/next.config.js`).
- **Auction House pages** (`/tools/auctions/<realm>`, `/tools/auctions/<realm>/<itemId>`,
  `/tools/auctions/item/<itemId>`) are built on first visit and rebuilt at most every five minutes. One is
  indexed, and listed in `/auctions-sitemap.xml`, only when it has a market value: a day 3 reporters scanned,
  with more than 5 units listed, in the last 14 days (`indexable` in `web/src/lib/auction-house.ts`). Every
  other price page says noindex. Item pages carry a Dataset, not a Product: nobody here sells the item.
- **RSS.** Every page advertises `/changes/feed.xml`. A post's item links its page on Everloot and names the
  original in its description.
- **Blue post pages** (`/changes/<id>-<slug>`, id from the stored post: `us-`, `eu-` or `bsky-`). /changes, the
  home page's What's new and the signed-in home's rail link here; each page links Blizzard's original. A wrong
  slug answers 308 to the canonical address, an unknown id 404. A page says `noindex, follow` until it has a
  reviewed write-up (`kb/curated/blue-writeups/`); then it is indexed, self-canonical, in the sitemap with the
  review date as `lastModified`, and carries an `Article` by Everloot based on Blizzard's post.
- **Security headers** in `web/next.config.js`: nosniff, `X-Frame-Options: SAMEORIGIN`, Referrer-Policy,
  Permissions-Policy, HSTS with `includeSubDomains`, an enforced CSP with only `object-src 'none'`,
  `base-uri 'self'` and `frame-ancestors 'self'`, and a report-only CSP that lists the analytics and ads
  hosts. AdSense supports only a nonce-based CSP, so script, connect and frame sources are not enforced. The
  report-only CSP has no report endpoint yet; violations show in the browser console.
  `Access-Control-Allow-Origin: *` is set in `headers()` in `web/next.config.js` for the two prerendered API
  routes, `/api/items/categories` and `/api/edges/client-layer`.

## IndexNow

- `INDEXNOW_KEY` (8 to 128 characters: letters, digits, dashes) is read from the environment. `/indexnow.txt`
  serves it, and every ping names that file as `keyLocation`. No key is committed. Without the variable the file
  is a 404 and nothing is sent.
- `pingIndexNow(urls)` in `web/src/lib/indexnow.ts` sends nothing for an empty list or another host.
- `/api/cron/indexnow` runs hourly (Cron Trigger `23 * * * *` in `web/wrangler.jsonc`, same `CRON_SECRET` auth as the snapshot cron). It submits
  /changes, its feed and /wow-forever when the changes list has an entry from the last two hours, and sends
  nothing when the list is empty. It decides from the entry count, never from a page answering 200.
- There is no automatic ping for a newly deployed page. To announce one, send a POST to
  `https://api.indexnow.org/indexnow` with `host`, `key`, `keyLocation` and `urlList`, or add the page to
  `changeUrlsToPing`.

## Steps for Carlos

Each row states what the repository shows on the date given. A step is Done only when a tracked file proves it;
everything else stays Open, including steps whose code is merged but whose account-side check is not recorded here.

| # | Step | State | Date |
|---|---|---|---|
| 1 | **Worker secret.** Add `INDEXNOW_KEY` with `npx wrangler secret put INDEXNOW_KEY` from `web/`. Generate one, for example 32 random hex characters. Then open `https://everloot.app/indexnow.txt` and confirm it shows the key. | Open | checked 2026-11-09 |
| 2 | **www redirect.** `www.everloot.app/*` is a route of the Worker, and the site answers 301 itself when a request reaches it on `www.everloot.app`. After the deploy, `curl -I https://www.everloot.app/about` should show a 301 to `https://everloot.app/about`. | Open | checked 2026-11-09 |
| 3 | **Google Search Console.** Add the property for `everloot.app`. Either verify by DNS, or set `GSC_VERIFICATION` (the content value of the meta tag) as a var in `web/wrangler.jsonc`. Submit `https://everloot.app/sitemap.xml`, `https://everloot.app/database-sitemap.xml`, `https://everloot.app/auctions-sitemap.xml` and `https://everloot.app/lore-sitemap.xml`. The lore sitemap now lists only the Forever-matching lore copies (2026-11-10); it uses the address the old lore sitemap had, so an earlier submission of it can stay. | Open | checked 2026-11-09 |
| 4 | **Bing Webmaster Tools.** Add the site, or import it from Search Console. Set `BING_VERIFICATION` if you verify by meta tag. Submit the same three sitemaps. IndexNow submissions show under "IndexNow" once the key works. | Open | checked 2026-11-09 |
| 5 | **MCP registry.** The public server (`https://everloot.app/mcp/public`) is published to the official MCP registry as `app.everloot/knowledge` (first published 2026-10-19; `server.json` is at version 0.9.1 since 2026-11-06, and the listing text is in `docs/2026-10-18-mcp-listings.md`). `EVERLOOT_MCP_PUBLIC` is `1` in the `vars` of `web/wrangler.jsonc`; without it the endpoint answers 404. | Done | 2026-11-06 |
| 6 | **Directories.** Glama is claimed by a DNS TXT record (`_glama-claim.everloot.app`, must stay) and ingests the registry entry. Smithery and mcp.so: check whether the registry publish reached them, submit by hand if not (`docs/2026-10-18-mcp-listings.md`). | Glama done; Smithery and mcp.so open | 2026-11-03 |
| 7 | **Bot protection (policy confirmed 2026-11-02).** Keep AI training blocked in Cloudflare and in `web/public/robots.txt`. Allow AI search and user-requested fetches (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User and PerplexityBot), as well as Googlebot and Bingbot. Check actual verified crawler events as well as user-agent probes; a spoofed user agent alone does not prove crawler access. Keep Bot Preference Sync off while the repository owns robots.txt. API and discovery clients should not receive browser challenges; preserve endpoint authentication, quotas and rate limits. | Open (standing policy) | 2026-11-02 |
| 8 | **Decided 2026-10-20:** the Warcraft Wiki copies under /lore are noindex and out of the sitemaps; /about names R21 Media Group, LLC. | Done | 2026-10-20 |
