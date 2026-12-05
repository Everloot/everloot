# Expiry for old builds in `everloot-next-cache` (applied 2026-12-05)

Prepared Fri 12/4/2026 as a proposal. **Applied Sat 12/5/2026** with Carlos's yes: the rule below was added with
`wrangler r2 bucket lifecycle add` and `lifecycle list` shows it beside the default multipart rule. The bucket measured
310 GB and 627,468 objects right before (295 GB on 12/4). Measure it again on 12/7 or later: Cloudflare removes expired
objects within about a day of their expiry, so the first drop shows once the 11/28 and older builds pass the 7-day mark.

## What is in the bucket

`everloot-next-cache` is the OpenNext incremental cache (`NEXT_INC_CACHE_R2_BUCKET` in `web/wrangler.jsonc` and
`web/wrangler.cron.jsonc`): pre-built pages, ISR pages, the fetch cache and the revalidation data.

OpenNext 1.20 keys every entry by build id (`computeCacheKey` in `@opennextjs/cloudflare`):

```
incremental-cache/<OPEN_NEXT_BUILD_ID>/<sha256 of the route>.cache
incremental-cache/<OPEN_NEXT_BUILD_ID>/<sha256 of the request>.fetch
```

Every deploy builds with a new build id, and `opennextjs-cloudflare deploy` fills the cache for that build id
(`populateCache`). A deploy never removes the previous build's entries, so each deploy leaves a full copy behind.

| Measure (R2 API / analytics, read-only, 12/4) | Value |
|---|---:|
| Bucket size, 12/4 | 295 GB, 586k objects |
| Growth | about +7–12 GB/day (256.9 GB on 11/30, 283.1 GB on 12/3) |
| Build-id prefixes seen in operations since 11/7 | 370 |
| Successful site deploys since 11/19 | 228 (longest gap between two: 1.66 days) |
| Build-id prefixes read on 12/3 and 12/4 | 13 and 20 (the live build and deploys that day) |

Storage price: $0.015 per GB-month, 10 GB-month included (shared by the account). The bucket is already far past the
included amount, so each extra GB kept for a month costs $0.015.

## Proposed rule

Expire objects under `incremental-cache/` **7 days** after they were last written:

```
npx wrangler r2 bucket lifecycle add everloot-next-cache expire-old-builds-7d incremental-cache/ --expire-days 7
```

Check, and undo if needed:

```
npx wrangler r2 bucket lifecycle list everloot-next-cache
npx wrangler r2 bucket lifecycle remove everloot-next-cache --id expire-old-builds-7d
```

The bucket's only rule today is the default "abort incomplete multipart uploads after 7 days" (read 12/4). Leave it.

## Why 7 days does not break ISR

- **The live build is recent.** Its entries were written at its deploy, and ISR rewrites an entry when it
  revalidates. The longest gap between successful deploys since 11/19 is 1.66 days, so the live build's entries are
  far younger than 7 days.
- **Old builds are never read again.** A build only reads its own build-id prefix. Entries of builds replaced days ago
  are dead weight.
- **Worst case if an entry of the live build did expire** (no deploy for more than 7 days and a page never
  revalidated in that time): OpenNext treats it as a cache miss and renders the page again, then stores it. That costs
  one render (CPU), not a broken page.
- **Rollback.** Rolling back to a Worker version older than 7 days would find its cache entries gone, and its pages
  would render again on first request. Keep 7 days rather than 2–3 so a rollback within a week still finds its cache.

## Expected effect

At +7–12 GB/day, 7 days of builds is about 50–85 GB instead of 295 GB and growing. That is roughly 210–245 GB less,
about **$3.2–3.7/month** at $0.015/GB-month, and it stops the growth. The saving grows as long as deploys keep adding
builds. Estimate only; measure the bucket size a day or two after the rule takes effect (Cloudflare removes expired
objects typically within 24 hours of their expiry).
