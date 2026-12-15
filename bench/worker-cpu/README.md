# Worker CPU benchmark kit

A local, repeatable measure of how much CPU the web Worker spends per rendered page. It is used to
judge render-path changes: build a baseline commit and a candidate commit, run both, compare scores.

It runs only on one machine, against local copies of every service. It never touches production,
production keys or the deployed site. It never writes to the checkout it reads: each commit is
cloned into a disposable folder (detached, no remote) and built there.

## What it measures

- 200 unique URLs in five weighted groups. Each URL is requested once per pass, against an empty
  persist folder with no incremental cache, so every measured request is a cold render.

  | Group | URLs | Weight |
  |---|---|---|
  | Guild roster views | 60 (6 guilds × 10 views) | 40% |
  | Character pages | 40 | 20% |
  | `/database` | 50 | 20% |
  | Lore | 25 | 10% |
  | Other (home, rankings, players, news) | 25 | 10% |

- The **score** is the weighted CPU-ms per render: Σ weight × mean CPU-ms of the group.
- CPU is read from `/proc/<pid>/task/*/schedstat` for every `workerd` thread before and after each
  request. Requests run one at a time with a short settle gap.
- **Idle CPU** is measured over 5 s after 20 warm-up requests (`/armory?warmup=N`, never part of the
  measured set) and subtracted from each request in proportion to its time window.
- The scorer prints the weighted score, idle CPU, wall-time p50 and a per-group table, writes
  `pass.json` (with the commit sha) and logs the persist folder it used.

### When a pass counts

A pass is **invalid**, gets no score and exits non-zero if any measured request:

- answers anything but 200 (every URL in the set is a real page, so a 404 from a broken seed, a
  redirect or a 5xx is not a render),
- answers a different status than the golden set for that URL, or
- is served from a cache (`x-nextjs-cache` or `x-everloot-edge-cache` is `HIT` or `STALE`).

`summary.mjs` refuses invalid passes and passes from different commits. `golden capture` fails the
same way if any URL does not answer 200, and `golden compare` fails on a golden set that holds a
non-200 page.

## Files

| File | Role |
|---|---|
| `bench.sh` | Host entry point: disposable build, then every step in a throwaway container on the internal network. |
| `run.sh` | In-container steps: `build`, `pass <n>`, `golden capture/compare`, `preview`, `probe`. |
| `urls.mjs` | URL set, groups and weights, and the warm-up URLs. |
| `score.mjs` | One measured pass, with the validity checks above. |
| `golden.mjs` | Captures and compares status, redirect target and normalized HTML for every URL. |
| `normalize.mjs` | The normalizer rules. Each rule is commented so a reviewer can check it hides nothing real. |
| `normalize.test.mjs` | Checks that the normalizer hides render noise but not ids, links, names or references. |
| `proxy.mjs` | Maps `SUPABASE_URL/rest/v1/*` onto local PostgREST. |
| `summary.mjs` | Markdown table of several passes: median score and noise. |

## Bench folder (`LOCAL`, never committed)

| Path | What |
|---|---|
| `env/bench.env` | Local values only (below). |
| `env/image` | The container image, pinned by digest. |
| `db/roles.sql`, `db/seed.sql` | Role setup and the synthetic seed. |
| `d1/*.sql` | The sample knowledge release as D1 SQL. |
| `golden/<sha>/`, `golden/BASELINE` | Golden sets per commit; `BASELINE` names the one passes are checked against. |
| `build/<sha>/` | Disposable copy and build of one commit. |
| `runs/<stamp>-<sha>-<step>.<random>/` | Logs, persist folders and `pass.json` files. |

`bench.env` holds exactly these keys. Values are local; none reaches a real service:

| Key | Value |
|---|---|
| `SUPABASE_URL` | `http://127.0.0.1:54321` (the proxy, inside the container) |
| `SUPABASE_SERVICE_ROLE_KEY` | a `service_role` JWT signed with the local PostgREST secret |
| `KNOWLEDGE_RELEASE_SHA256` | sha256 of the sample `release.sqlite` |
| `EVERLOOT_ARMORY` | `1` (roster and character pages on) |
| `EVERLOOT_ARMORY_LOOKUP` | `0` (no live armory lookups; pages read the seeded rows only) |
| `NODE_ENV` | `production` |

## Pinned inputs

Record these in the private handoff for every result; a comparison is only valid when they match.

| Input | How it is pinned |
|---|---|
| Container image | `node:24-bookworm` by digest, in `LOCAL/env/image` (it has git, which the build's cache-version step needs) |
| Postgres / PostgREST | `bench-pg` and `bench-rest` by image id |
| Commit under test | full sha, in every run folder name and in `pass.json` |
| Dependencies | the commit's own lock files (`npm ci`) |
| Seed | sha256 of `db/roles.sql` and `db/seed.sql` (fixed random seed; timestamps relative to `now()`) |
| Knowledge release | sha256 of `release.sqlite` (= `KNOWLEDGE_RELEASE_SHA256`) and of `d1/*.sql` |
| Golden baseline | `golden/BASELINE` sha and `statuses.json` `at` |

## One-time setup

1. Create the internal network: `docker network create --internal bench-net`. Containers on it have
   no route out; `bench.sh` refuses to run if it is missing or not internal.
2. Start Postgres 16 as `bench-pg` on `bench-net`. Apply `db/roles.sql` (the `anon`,
   `authenticated`, `service_role` and `authenticator` roles and default grants), then every file in
   `supabase/migrations/` in order.
3. Apply `db/seed.sql`. It seeds synthetic armory data through the `armory_upsert_characters` and
   `armory_upsert_guild` RPCs:
   - 6 guilds: 3 US guilds (180, 150 and 120 members) and 3 EU guilds (90, 60 and 40 members).
   - About 80% of members have a stored character row.
   - Every name is generated from syllables with a fixed seed. No real player data is used.
4. Start PostgREST as `bench-rest` on `bench-net` (`bench-pg` as database, `anon` as anon role, a
   local JWT secret). Sign a `service_role` JWT with that secret for `bench.env`.
5. Build the sample knowledge release once (`npm run sample-release` in `web/` of the baseline
   commit) and export it as D1 SQL into `LOCAL/d1/` with `node scripts/cf-release-d1.mjs`. Put its
   sha256 in `bench.env`. Candidates reuse the same files.
6. Pin the image: write `node:24-bookworm@sha256:<digest>` into `LOCAL/env/image`.

## Running

```sh
export SRC=/path/to/everloot LOCAL=/path/to/bench-local

# Baseline
REF=<baseline sha> ./bench.sh build            # clone -> LOCAL/build/<sha>, npm ci, cf:build
REF=<baseline sha> ./bench.sh probe            # outside canaries must fail
REF=<baseline sha> ./bench.sh golden capture   # operator step; first capture becomes golden/BASELINE
REF=<baseline sha> ./bench.sh sample 3         # probe, golden compare, 3 passes, summary

# Candidate: same pinned inputs, checked against the baseline golden set
REF=<candidate sha> ./bench.sh build
REF=<candidate sha> ./bench.sh sample 3

REF=<sha> ./bench.sh preview                   # `opennextjs-cloudflare preview` serves a roster page once
```

- `build` is the only step with outside network: `npm ci` runs on the default Docker network with
  install scripts off and no bench env. `cf:build` and every later step run on `bench-net`.
- `build` refuses to overwrite an existing `LOCAL/build/<sha>`; run `teardown` first to rebuild.

## How each pass is isolated

- **Mounts.** The app under test sees `LOCAL/env`, `LOCAL/d1` and `LOCAL/golden` read only. Each
  step gets one new writable folder, `LOCAL/runs/<stamp>-<sha>-<step>.<random>` (made atomically, so runs started together never share it), and nothing else in `LOCAL`
  is writable. `golden capture` is the only step that writes golden pages: it is run by hand, and
  only its destination `LOCAL/golden/<sha>` is writable. `bench.sh` sets `golden/BASELINE` on the
  host after a successful first capture. `npm ci` gets no `LOCAL` mount at all. The disposable copy
  `LOCAL/build/<sha>` stays writable because it is that commit's own build output.
- Measured passes use `wrangler dev --local` on the built bundle with a new, empty `--persist-to`
  folder per pass. Only the D1 knowledge release is loaded into it. There is no incremental cache and
  no prerendered pages, and nothing from an earlier pass carries over.
- `preview` is run once to show the stock preview path also works on the same build. The preview CLI
  does not hand `--env-file` to `wrangler dev` (and turns off wrangler's `.env` loading), so `run.sh`
  passes each bench value as `--var`. Wrangler prints those values in `preview.log`, which stays in
  `LOCAL`.

## Network check (AC-1)

`probe` fetches two non-production canaries (`https://example.com/` and `http://1.1.1.1/`, the second
needs no DNS) from inside the bench network. Any answer, even an error status, fails the probe.
`sample` runs it first and stops if it fails.

## Teardown

```sh
REF=<sha> ./bench.sh teardown                  # removes LOCAL/build/<sha>
docker rm -f bench-pg bench-rest               # local database and API (seeded data goes with them)
docker network rm bench-net
```

`LOCAL/runs` and `LOCAL/golden` are kept until you remove them by hand.

## Notes

- **Build path.** The OpenNext build embeds absolute paths, for example the `@vercel/og` wasm and
  font imports in `handler.mjs`. The disposable copy is therefore mounted at its own host path.
- **CA bundle.** `workerd` will not start without system CA certificates. `bench.sh` mounts the host's
  `/etc/ssl/certs` read-only so every image works the same. This opens no network access.
- **Run as the host user.** Containers run as the host uid/gid so files in `LOCAL` stay owned by
  that user.

## Known gaps

- **`/database` is undercounted.** Its facts come from R2 aggregates, fetched from a hard-coded R2
  host. The bench has no R2 and no outside network, so `/database` pages render in their
  "client layer only" shape. Real `/database` CPU is higher than this kit reports.
  - Achievement, title, mount and zone detail pages answer 404 in this shape, so they are not in
    the set.
  - Item, NPC, quest, spell and faction details, plus the list pages, are used instead.
  - No DNS or CA tricks are used to fake R2.
- **Lore covers only pages the sample release has.**
  - Included: the zone pages (ids 100–120), untyped ids 2 and 6, `/lore` and `/lore/zones`, all
    under their canonical `<id>-<name>` slugs.
  - Excluded: NPC pages (ids 4, 7), quest pages (ids 5, 8) and the item page (`grommash-axe`).
    They answer 500 without R2 data.
  - Id 121 is left out to keep the group at 25. Ids 1 and 3 are left out: id 3 is a wiki redirect
    stub pointing at id 1 ("Thrall"); the pair is kept out so redirects do not enter the set.
- **Synthetic data.** Roster and character pages render the synthetic seed. Their CPU depends on
  guild size and stored-row share, so keep the seed fixed when comparing passes.
- **Draft news.** News posts marked `status: draft` are not served, so they are not in the set.
