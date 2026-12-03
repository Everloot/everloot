# Cookieless scraper rate limit: proposal

**Status: PROPOSAL ONLY, NOT APPLIED.** No WAF rule, rate-limit rule, custom rule, dashboard setting, DNS record, secret or
Worker binding was created or changed by the branch that adds this document. Nothing here has been tested against the
live zone. Applying it needs a human with dashboard access to `everloot.app`, because the repository's deploy workflow
only uploads the Worker and never manages WAF configuration.

- Date: 2026-12-02
- Author: `[SrDev-Bot]` (`opencode/deepseek-v4.1-flash-free`), for review by Carlos / the zone owner
- Related branch: `perf/everloot-items-corpus-cache-20261202` (cache-key fix; this document only)
- Zone: `everloot.app` (Cloudflare Free plan)

## Why this is being proposed

The branch that carries this document removes the two reasons a public page was re-rendered per request:

- `/database/items/<numeric id>` now keys only on `drops`, so a scraper appending `?x=1`, `?cachebust=…` or any other
  ignored parameter gets the same edge entry as the clean URL.
- `/api/corpus/public` now keys only on `kinds`/`offset`/`limit`, canonicalised the way its route reads them, and an
  anonymous answer is shared at the edge.

That is the primary fix. A WAF/rate-limit rule is defence in depth for the traffic that still asks for a different page
on every request, uses many addresses, or deliberately bypasses the cache. It is not a substitute for the cache fix and
it must not be treated as one.

The zone already spends its one Free-plan rate-limiting rule on `/database/*` (`web/wrangler.jsonc` says so), and it
already has a skip rule that lets `x-everloot-check` past its bot and rate-limit rules for the deploy warm-up, the
15-minute site-health check and `scripts/launch_smoke.py`. This proposal therefore describes a **review and possible
extension of the existing rule**, not a clean-slate rule. The current expression, threshold, action and custom-rule
occupancy cannot be read from this repository or from this machine, and are not guessed below.

## What this proposal will not do

- It does not touch OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Googlebot, Bingbot, or any
  other crawler the site's `web/public/robots.txt` allows. They are explicitly skipped.
- It does not block the deploy warm-up, the site-health check, or the launch smoke: the existing `x-everloot-check` skip
  rule must remain first, unchanged.
- It does not change DNS, secrets, environment variables, `wrangler.jsonc` bindings, GitHub Actions, or the Worker.
- It does not add repository automation for the Cloudflare API. A WAF change is a reviewed dashboard/API action by a
  human, not a deploy side effect.

## Existing configuration this must fit

Known from the repository (not from the dashboard):

| Fact | Source | Consequence |
|---|---|---|
| The zone is on the Free plan | `web/wrangler.jsonc` comment | One rate-limiting rule, five custom rules, 10 s period, IP counting, no regex, no cache exclusion |
| The one rate-limiting rule is the `/database/*` scraper rule | `web/wrangler.jsonc` | Extend or replace it; a second rule cannot be added |
| A skip rule lets `x-everloot-check` past the bot and rate-limit rules on `/database/*` | `web/scripts/cf-warm.mjs`, `.github/workflows/site-health.yml`, `scripts/launch_smoke.py` | Keep it first; do not widen or narrow it in this change |
| Deploy warm-up and site health depend on that skip rule | `.github/workflows/deploy-worker.yml`, `.github/workflows/site-health.yml` | A new rule that runs before it, or a changed secret, fails deploys and opens false site-down issues |

Unknown without dashboard access, and deliberately not asserted below: the existing rule's expression, threshold,
action, mitigation time, whether `/database/items/*` is already inside it, and how many of the five custom-rule slots
are used.

## Expressions

Cloudflare's rule language is wirefilter. Two things matter on this zone:

- On Free, a rate-limiting rule's expression may use only **Path** and **Verified Bot**; counting is by IP, the period
  is fixed at 10 s, and cached assets cannot be excluded. Regex (`matches`) is a Business/Enterprise feature and is not
  available. A Free custom rule has the normal request fields (including user agent and query string) but still no
  regex, and no `cf.bot_management.verified_bot` (that field is Enterprise-only outside rate-limiting rules).
- `cf.bot_management.verified_bot` is available in **rate-limiting** rules on every plan. It is the clean way to exempt
  Googlebot, Bingbot and the rest of Cloudflare's verified list without maintaining a user-agent list.

### A. Free-plan rate-limiting expression (the variant that can be applied today)

This is the expression to put in the existing `/database/*` rule (or in its replacement if the current rule is being
rewritten). It extends the existing scope to the corpus feed:

```txt
(
  starts_with(http.request.uri.path, "/database/items/")
  or http.request.uri.path eq "/api/corpus/public"
)
and not cf.bot_management.verified_bot
```

Notes:

- `starts_with()` is a function, not an operator; write it exactly as above. `http.request.uri.path wildcard
  "/database/items/*"` is an equivalent if the expression editor prefers the operator form.
- This also matches the named/subclass lists under `/database/items/` (for example `/database/items/weapons`), not only
  numeric item ids. They are cheaper and cacheable, but including them is harmless at the threshold below and avoids
  needing regex on Free. On Business+, use the precise expression in section B.
- Static assets never match: `/_next/static/*`, images, CSS and JS are outside both paths. No extra clause is needed.
- `_rsc` requests do match. On Free they cannot be excluded here (no query field), so they are excluded by the skip rule
  in section C. See the evasion note below.

### B. Precise expression (Business or Enterprise, for comparison)

If the zone moves to a plan with regex and richer rate-limit fields, this is the expression to prefer. It matches only
numeric item detail pages, exempts verified bots and the named search/user crawlers, and keeps `_rsc` (Next.js client
navigation) out of the counter:

```txt
(
  http.request.uri.path matches "^/database/items/[0-9]+/?$"
  or http.request.uri.path eq "/api/corpus/public"
)
and not cf.bot_management.verified_bot
and not http.user_agent contains "OAI-SearchBot"
and not http.user_agent contains "ChatGPT-User"
and not http.user_agent contains "Claude-SearchBot"
and not http.user_agent contains "Claude-User"
and not http.user_agent contains "PerplexityBot"
and not http.user_agent contains "Googlebot"
and not http.user_agent contains "Bingbot"
and not http.request.uri.query contains "_rsc="
and not starts_with(http.request.uri.path, "/_next/")
```

The extra user-agent clauses are redundant with `cf.bot_management.verified_bot` for Googlebot/Bingbot, and are kept
so a crawler that is temporarily missing from Cloudflare's verified list is still exempt. The `/_next/` clause is also
redundant with the path match; it is there so an auditor can see that static traffic is intentionally out of scope.

Do **not** paste section B into a Free-plan rule: regex is rejected, and user-agent/query fields are not available in a
Free rate-limiting expression.

### C. Free-plan skip custom rule (keeps the allowed crawlers and client navigation out of the counter)

Custom rules on Free support `contains` (no regex) and can use `http.user_agent` and `http.request.uri.query`. Add this
as a **Skip** rule that skips **Rate limiting** only, and place it before the rate-limit rule. Do not skip bot
protection or Managed Rules with it:

```txt
(
  starts_with(http.request.uri.path, "/database/items/")
  or http.request.uri.path eq "/api/corpus/public"
)
and (
  http.user_agent contains "OAI-SearchBot"
  or http.user_agent contains "ChatGPT-User"
  or http.user_agent contains "Claude-SearchBot"
  or http.user_agent contains "Claude-User"
  or http.user_agent contains "PerplexityBot"
  or http.user_agent contains "Googlebot"
  or http.user_agent contains "Bingbot"
  or http.request.uri.query contains "_rsc="
)
```

This consumes one of the five Free custom-rule slots. **If the zone is already at 5/5, this cannot be added without
freeing a slot**; in that case either fold the crawler/`_rsc` clauses into an existing skip rule (if one already covers
these paths) or leave the rate-limit rule's verified-bot exclusion as the only exemption and accept that `_rsc`
requests count. That trade-off must be decided in the dashboard, not in this document.

The existing `x-everloot-check` skip rule is separate and stays as it is. It is not replaced by section C: a static
user-agent string is forgeable, a shared secret is not.

### Evasion note for `_rsc`

Excluding `_rsc` protects real client-side navigation, but a scraper that learns about it can add `_rsc=1` to every
request to stay out of the counter. That is acceptable only because the cache-key fix is the primary mitigation: the
scraper still gets the same cached page for the same `kinds`/`offset`/`limit` or item id, so it no longer mints a new
render. If abuse through `_rsc` is observed, remove the `_rsc` clause (accepting that prefetches count) or move to a
paid plan and use the precise expression in section B, where `_rsc` can be excluded without giving up the rest of the
matching.

## Recommended action and thresholds

The Free plan fixes the period at 10 s and counts by IP. The only free choices are the request count, the action and
whether the corpus path joins the rule.

| Setting | Recommendation | Why |
|---|---|---|
| Rule | Extend the existing `/database/*` scraper rule with `/api/corpus/public` | Free allows one rate-limiting rule; the existing one is already the right home |
| Expression | Section A | Only Path + Verified Bot are available on Free |
| Counting | IP (implicit `cf.colo.id` + IP) | Free supports IP only; counters are per data centre |
| Period | 10 s (fixed) | Free |
| Requests per period | **30** (3 requests/s per IP) as the starting point | A browser page plus its prefetches is a handful of requests; a scraper at 3+ rps is the pattern being stopped. Tighten to 20 or loosen to 60 after one week of Security Events data |
| Action | **Managed Challenge** | Browsers pass it and the counter resets on a pass; non-browser scrapers fail. Block is a later step, not the first |
| Mitigation | 10 s (challenge actions throttle; no duration on Free) | Free resets the counter when a visitor passes |
| Also apply to cached assets | On, forced | Free cannot disable it; the edge cache does not shield a caller from the counter |

If the existing rule's threshold is already lower (for example 20/10 s) or higher, keep the existing value for
`/database/*` and decide separately whether the corpus feed should share it. The corpus feed is also read by MCP clients
that cannot solve a challenge; a normal polling client stays well under 3 rps, but an aggressive integration could be
challenged. Start with the corpus path in the rule, watch for challenged MCP clients, and remove the corpus path from
the expression if that happens (the cache fix already protects it).

Do not switch to **Block** until Managed Challenge has run for at least a week and Security Events show the challenged
traffic is automated. A Free-plan Block returns Cloudflare's default 403 with no custom JSON body (custom block
responses are Pro+), which is a worse experience for a misclassified API client than a challenge.

## False positives and mitigations

| Risk | Who | Mitigation |
|---|---|---|
| Carrier-grade NAT, campus, office or VPN egress | Many real readers share one IP; 30 requests/10 s can be one busy office | Start with Managed Challenge, not Block; watch the challenge rate by ASN; raise to 60/10 s or add a Skip rule for a known ASN (one custom-rule slot) |
| Client-side navigation prefetch | Real browsers opening several item links quickly | `_rsc` skip in section C |
| Search and AI-search crawlers | Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot | Verified-bot exclusion in section A plus the explicit user-agent skip in section C |
| MCP clients polling the public corpus | Non-browser API clients that cannot solve a challenge | Keep the threshold at 3 rps; monitor; remove `/api/corpus/public` from the expression if challenged |
| Deploy warm-up, site health, launch smoke | CI checks that must see real pages | Keep the existing `x-everloot-check` skip rule first and unchanged; never let a new rule run before it |
| Users with many tabs or a fast pager | Bursts above 3 rps | Challenge is a one-time interruption and resets on pass; raise the threshold if the challenge rate on browsers rises |

## Free-plan constraints

Anything that needs one of these is out of scope until the zone's plan changes:

- **One rate-limiting rule per zone.** It is already used by the `/database/*` scraper rule. This proposal extends or
  replaces that rule; it cannot add a second one.
- **Five custom rules per zone.** The skip rule in section C needs a slot; current occupancy is unknown. If the zone is
  at 5/5, free a slot or merge the clauses into an existing rule.
- **10 s period and 10 s mitigation.** The threshold cannot be expressed per minute or per hour.
- **IP counting only.** No path, header, cookie, ASN or JA3/JA4 characteristics on Free; no `cf.unique_visitor_id`.
- **No regex.** `matches` is Business+. Use `starts_with()`/`wildcard` and `contains` on Free.
- **No cache exclusion.** "Also apply rate limiting to cached assets" is forced on, so a cache hit still increments the
  counter. The Worker's edge cache does not protect a caller from the rate limit.
- **No Log action.** Free supports all actions except Log, so the rollout must start with Managed Challenge and use
  Security Events as the observation step.
- **No custom block response.** Custom JSON/HTML block bodies are Pro+.
- **Cannot verify or apply from this repository.** The deploy workflow uploads the Worker only. There is no WAF
  Terraform, API call or wrangler command in the repo, and this machine is not authenticated to Cloudflare.

## Staged rollout

1. **Read the current rule (human, dashboard).** Record the existing expression, threshold, action and the number of
   custom rules in use. If `/database/items/*` is already covered, the only change may be adding the corpus path.
2. **Add the skip rule first.** Section C, action Skip → Rate limiting, placed before the rate-limit rule. Confirm the
   existing `x-everloot-check` skip rule is still first and still matches.
3. **Observe for 24 hours.** Leave the rate-limit rule unchanged if it already exists. Use Security Events to see what
   would have matched the new expression, especially whether real browsers or MCP clients appear.
4. **Extend the rate-limit rule.** Add `/api/corpus/public` and set the threshold to 30/10 s if the existing value is
   not already in that range. Keep Managed Challenge.
5. **Observe for one week.** Compare challenge rate, pass rate, browser 403s, crawler 200s and Worker CPU/request.
6. **Tighten or loosen once.** Move the threshold by no more than 2× in either direction. Do not add Block yet.
7. **Only then consider Block** for the HTML item pages, and only if Security Events show the challenged traffic is
   automated and MCP/API traffic is not affected.

Each step is reversible on its own; do not combine the skip rule, the expression change and a threshold change in one
deploy of the rule.

## Measurement

Before and after the change, read these from the dashboard or the GraphQL Analytics API:

1. **Security Events** (`firewallEventsAdaptive`): filter by the rule name, then group by `action`, `clientRequestPath`,
   `clientASN` and `userAgent`. Watch for challenges on browser user agents and on the crawler list.
2. **Worker CPU per request** (`workersInvocationsAdaptive`): `sum.cpuTimeUs / sum.requests` for `everloot-web`, before
   and after. The WAF change should reduce origin work only if it stops misses; the cache fix is what moves this number.
3. **Edge hits** (`httpRequestsAdaptiveGroups` by `clientRequestPath`): the share of `/database/items/*` and
   `/api/corpus/public` answered from cache. A direct check is `curl -D -` on the same URL twice and
   `x-everloot-edge-cache: HIT` on the second.
4. **Crawler health**: Googlebot/Bingbot/OAI-SearchBot requests must still return 200, not a challenge. Check Search
   Console and the site-health workflow; section C exists to keep this true.
5. **MCP health**: `/mcp/public` and `/api/corpus/public` must still answer; the site-health check already covers the
   public MCP.

Success looks like: no increase in browser challenge rate, crawler 200s unchanged, and a lower CPU/request on the two
paths after the cache fix has been live for a week. A WAF rule that lowers CPU by blocking real readers is a failure,
not a success.

GraphQL starting point (same account token the burn scripts use):

```graphql
query WafAndCpu($zoneTag: String!, $accountTag: String!, $scriptName: String!, $start: Time!, $end: Time!) {
  viewer {
    zones(filter: { zoneTag: $zoneTag }) {
      firewallEventsAdaptive(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
        orderBy: [datetimeHour_ASC]
      ) {
        dimensions { datetimeHour action clientRequestPath clientASN userAgent }
        count
      }
    }
    accounts(filter: { accountTag: $accountTag }) {
      workersInvocationsAdaptive(
        limit: 10000
        filter: { scriptName: $scriptName, datetime_geq: $start, datetime_leq: $end }
        orderBy: [datetimeDay_ASC]
      ) {
        dimensions { datetimeDay }
        sum { requests cpuTimeUs }
        quantiles { cpuTimeP50 cpuTimeP99 }
      }
    }
  }
}
```

`firewallEventsAdaptive` is available on Free; `firewallEventsAdaptiveGroups` is not, so the query above uses the
non-grouped dataset and aggregates in the client. Confirm the exact dataset/field names against the zone's enabled
settings before relying on the result.

## Rollback

- Set the rate-limit rule back to its previous expression and threshold, or disable it.
- Delete the skip rule from section C (or restore the previous version if its clauses were merged into an existing rule).
- The `x-everloot-check` skip rule and the Worker are untouched, so deploys, site health and the cache fix keep working
  through the rollback.
- No code revert is needed. Cache entries expire on their own TTLs (300 s corpus and lists, 3600 s item detail).

## Open questions for the zone owner

1. What is the existing `/database/*` rule's expression, threshold, action and mitigation today?
2. How many of the five Free custom rules are used, and is the `x-everloot-check` skip rule one of them?
3. Is `/database/items/*` already inside the existing rule, or only the list pages?
4. Should `/api/corpus/public` share the HTML threshold, or stay out of the rate limit until an MCP client is observed
   being challenged?
5. Is the plan expected to stay Free, or is a Pro/Business upgrade likely? Section B is the better long-term expression
   but cannot be applied on Free.

Until those are answered in the dashboard, this document is a proposal only.
