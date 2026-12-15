# Worker CPU benchmark kit

A local, repeatable measure of how much CPU the web Worker spends per rendered page. It is used to
judge render-path changes: run it before and after a change and compare the score.

It runs only on one machine, against local copies of every service. It never touches production,
production keys or the deployed site, and it does not change any code under `web/`.

## What it measures

- About 200 unique URLs in five weighted groups. Each URL is requested once per pass against an empty
  cache, so every request is a full render.

  | Group | URLs | Weight |
  |---|---|---|
  | Guild roster views | 60 (6 guilds × 10 views) | 40% |
  | Character pages | 40 | 20% |
  | `/database` | 50 | 20% |
  | Lore | 25 | 10% |
  | Other (home, rankings, players, news) | 25 | 10% |

- The **score** is the weighted CPU-ms per render: Σ weight × mean CPU-ms of the group.
- CPU is read from `/proc/<pid>/task/*/schedstat` for every `workerd` thread (all threads of the
  Worker runtime) before and after each request. Requests run one at a time with a short settle gap.
- **Idle CPU** is measured over 5 s after 20 warm-up requests (`/armory?warmup=N`, never part of the
  measured set). It is subtracted from each request in proportion to its time window.
- The scorer also prints the wall-time p50, edge-cache hits (which should be 0) and a per-group
  table. It writes `pass.json` and logs the persist folder it used.

## Files

| File | Role |
|---|---|
| `bench.sh` | Host entry point. It runs `run.sh` in a throwaway `node:24-bookworm-slim` container on the internal Docker network. |
| `run.sh` | In-container steps: `setup`, `pass <n>`, `golden capture/compare`, `preview`, `probe`. |
| `urls.mjs` | URL set, groups and weights, and the warm-up URLs. |
| `score.mjs` | One measured pass. |
| `golden.mjs` | Captures and compares status codes plus normalized HTML for every URL. |
| `normalize.mjs` | The normalizer rules. Each rule is commented so a reviewer can check it hides nothing real. |
| `proxy.mjs` | Maps `SUPABASE_URL/rest/v1/*` onto local PostgREST. |
| `summary.mjs` | Builds a markdown table of several passes: median score and noise. |

## What stays out of git

These live only on the bench machine, in a folder outside any worktree (`LOCAL`):

- `env/bench.env`: local URLs, a locally signed service JWT and the sample release hash. None of
  them reach a real service.
- `db/`: role setup and the synthetic seed SQL.
- `d1/`: the sample knowledge release as D1 SQL.
- `golden/`: the baseline status codes and HTML.
- `runs/`: logs, persist folders and `pass.json` files.

## One-time setup

1. Build the site from a clean checkout: `npm ci` and `npm run cf:build` in `web/`.
2. Create the internal network: `docker network create --internal bench-net`. Containers on it have
   no route to the internet.
3. Start Postgres 16 (`bench-pg`) on `bench-net`. Create the `anon`, `authenticated`, `service_role`
   and `authenticator` roles and default grants, then apply every file in `supabase/migrations/` in order.
4. Seed synthetic armory data through the `armory_upsert_characters` and `armory_upsert_guild` RPCs.
   - 6 guilds: 3 US guilds (180, 150 and 120 members) and 3 EU guilds (90, 60 and 40 members).
   - About 80% of members have a stored character row.
   - Every name is generated from syllables with a fixed seed. Timestamps are relative to `now()`.
   - No real player data is used.
5. Start PostgREST (`bench-pg` as database, `anon` as anon role, a local JWT secret) as `bench-rest` on
   `bench-net`. Sign a `service_role` JWT with that secret for `bench.env`.
6. Build the sample knowledge release and export it as D1 SQL into `LOCAL/d1/`. Put its sha256 in
   `bench.env` as `KNOWLEDGE_RELEASE_SHA256`.
7. Run `./bench.sh setup`. It runs `opennextjs-cloudflare populateCache local` and copies the
   resulting `.wrangler/state` (prerendered pages) to `LOCAL/base-state`.

## Running

```sh
export SRC=/path/to/everloot LOCAL=/path/to/bench-local
./bench.sh probe              # an outside request must fail (network check)
./bench.sh golden capture     # baseline status codes + normalized HTML
./bench.sh golden compare     # must report 0 differences
./bench.sh pass 1             # one measured pass
./bench.sh sample 3           # probe, setup, golden capture+compare, 3 passes, summary
./bench.sh preview            # `opennextjs-cloudflare preview` serves a roster page once
```

## How each pass is isolated

- Measured passes use `wrangler dev --local` on the built bundle. Each pass gets a fresh, empty
  `--persist-to` folder.
- That folder is first filled with a copy of `base-state` (the build's prerendered pages) and the
  D1 knowledge release. Nothing written by an earlier pass carries over.
- `populateCache` has no persist-folder option, which is why the kit copies its output.
- `preview` is run once to show the stock preview path also works on the same build. The preview CLI
  does not hand `--env-file` to `wrangler dev` (and turns off wrangler's `.env` loading), so `run.sh`
  passes each bench value as `--var`. Wrangler prints those values in `preview.log`; they are local
  bench values, and the log stays in `$LOCAL`.

## Notes

- **Source mount path.** The OpenNext build embeds absolute paths, for example the `@vercel/og`
  wasm and font imports in `handler.mjs`. `bench.sh` therefore mounts the checkout at its own host
  path (`BENCH_SRC`), not at a fixed path.
- **CA bundle.** `workerd` will not start without system CA certificates, and the slim image has
  none. `bench.sh` mounts the host's `/etc/ssl/certs` read-only. This does not open any network
  access.
- **Run as the host user.** The container runs as the host uid/gid so files in `LOCAL` stay
  owned by that user.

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
