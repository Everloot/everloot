# Releasing

Eight things ship from this repository, each differently: the four in the table, then the protocol
package, the MCP server, the knowledge release and the bulk export, each with its own section below.

| What | How it ships | Version |
|---|---|---|
| The site (`web/`) | Every merge to `main` that touches `web/`, `kb/` or `packages/protocol` deploys the Cloudflare Worker through `.github/workflows/deploy-worker.yml` once the Release checks pass on that commit (a failed check deploys nothing), then warms and checks every sitemap page. Rollback: `npx wrangler rollback` from `web/`, or re-run the workflow on an older commit | none |
| The addon, tagged (a regular release by default) | A `addon-v*` tag runs `.github/workflows/release.yml` and creates a GitHub release | `0.3.x` |
| The addon, nightly | `.github/workflows/nightly.yml` makes a pre-release from `main` when it has changed | `0.3.x-nightly.<date>.<run>` |
| The desktop app | A `desktop-v*` tag runs `.github/workflows/desktop-release.yml`, which builds Windows, macOS and Linux installers and publishes a GitHub release with `SHA256SUMS` ([`desktop/README.md`](../desktop/README.md#release)) | `0.1.x` |
| The MCP server | A version bump in three files merges and deploys with the site; a maintainer then publishes that version to the MCP registry by hand ([MCP server](#mcp-server)). `.github/workflows/mcp-image.yml` builds its container image on demand | `0.9.x` |

The site's download link (`web/public/downloads/`) points at the newest tagged-version zip committed to the
repository. It is a regular release unless the owner asked for an Alpha or Beta. A nightly never changes it.

## Pull request titles

Title every pull request `type(scope): plain sentence`. The title becomes a line in the release
notes. `.github/workflows/pr-title.yml` rejects a title that does not fit, and
[`scripts/check_pr_title.py`](../scripts/check_pr_title.py) holds the rules.

- Types: `feat`, `fix`, `perf`, `refactor`, `docs`, `chore`, `data`
- Scopes: `addon`, `web`, `kb`, `companion`, `desktop`, `protocol`, `mcp`, `game-data`, `infra`, `docs`
- Example: `feat(web): the raid builder shows which tree each buff needs`

Dependabot pull requests and the rolling `data/changes` pull request are exempt; both already use the
convention. GitHub groups the generated notes by the pull request's area label (`addon`, `web`, `kb`,
`mcp`, `game-data`, `security` and so on) as set in `.github/release.yml`, so label a pull request
with its area before it merges.

## Stable release

1. On a branch, bump the version in `addon/Everloot.toc` (`## Version:`) and `addon/core.lua`
   (`E.VERSION`). Both must carry the same number.
2. Run `python scripts/package-addon.py` and commit the new
   `web/public/downloads/Everloot-<version>.zip`. The download link and its label need no edit: the upload
   page resolves the newest zip in that folder, so the link cannot disagree with the file.
3. In `CHANGELOG.md`, move the entries from `[Unreleased]` to a new `## [<version>] - <date>`
   section. The release uses this section as the top of its notes, so write it for players.
4. Open a pull request titled `chore(addon): release <version>`, wait for checks, merge it.
   A release is a regular release by default: leave out any `Release channel:` line. Add `Release channel: Alpha`
   or `Release channel: Beta` to that version's changelog section only when the owner asks for that release to be an
   Alpha or a Beta (see [Release channel](#release-channel)). Keep live-client verification limits in the notes either way.
   Before a verified stable release, update the Alpha copy on the home, upload and download pages together.
   Record the live WoW: Forever check for the exact release ZIP in the pull request before setting
   `ADDON_LIVE_VERIFIED` in `web/src/lib/addon-release.ts` to `true`.
5. Tag the merge commit and push the tag:

   ```bash
   git fetch origin && git checkout main && git pull
   git tag -a addon-v<version> -m "Everloot addon <version>"
   git push origin addon-v<version>
   ```

The workflow then:

1. checks that the tag matches the version in the TOC and that `CHANGELOG.md` has a section for it;
2. runs the addon tests;
3. rebuilds the zip with `scripts/package-addon.py` and fails if it differs from the committed one;
4. creates the GitHub release with the zip, a byte-identical copy named `Everloot-<version>-forever.zip` and a
   `SHA256SUMS` file listing both. WowUp's GitHub installs pick the file by its `-forever` suffix; the site,
   CurseForge and Wago use the unsuffixed zip. The notes are the
   changelog section followed by GitHub's generated list of pull requests since the previous
   `addon-v*` tag.
5. uploads that same tested archive to CurseForge project `1762765`, for Forever `1.60.1`.
   The `CF_API_KEY` repository secret authenticates the upload. Every upload is a CurseForge Release file, because the
   CurseForge app syncs only Release files by default (Beta and Alpha files reach only players who opt in). The exact
   changelog line `Release channel: Alpha` names the file "Everloot <version> Alpha" instead of "Everloot <version>".
   Nightlies stay on GitHub only. CurseForge approval may take time after upload.
6. uploads the same archive to Wago Addons for Forever `1.60.1`, in the request shape of the BigWigs packager's
   `upload_wago`. The `WAGO_API_TOKEN` repository secret authenticates it and the `WAGO_PROJECT_ID` repository
   variable names the project. While either is empty, the job prints a warning and skips the upload; the release and
   the CurseForge job are unaffected. Stability follows the changelog: `Release channel: Alpha` uploads as `alpha`,
   `Release channel: Beta` as `beta`, anything else as `stable`. The first upload with the real token is still
   unchecked against Wago's own developer documentation, so watch that run and the project's Versions page.
   Once the project id exists, add `## X-Wago-ID: <id>` to `addon/Everloot.toc` in a release pull request (the
   zip is rebuilt from the TOC, so do not add an empty field to an already packaged version).

## Release channel

Tagged addon releases are regular releases. Everloot is past Alpha on CurseForge, and an Alpha or Beta label makes
the update look unfinished: a GitHub pre-release, a Wago `alpha` or `beta` upload, an "Alpha" CurseForge name. Add a
`Release channel:` line to the changelog section only when the owner asks for that release to be an Alpha or Beta.

| Changelog line | GitHub release | CurseForge file | Wago stability |
|---|---|---|---|
| none (default) | Regular release | "Everloot <version>" | `stable` |
| `Release channel: Alpha` | Pre-release | "Everloot <version> Alpha" (still a Release file) | `alpha` |
| `Release channel: Beta` | Regular release | "Everloot <version>" | `beta` |

The line must match exactly; `.github/workflows/release.yml`, `scripts/upload-curseforge.py` and
`scripts/upload-wago.py` read it from the notes.

WowInterface has no automation yet. Its first listing is made by hand on wowinterface.com; after that, the BigWigs
packager style of update needs `## X-WoWI-ID: <id>` in the TOC and a `WOWI_API_TOKEN` repository secret, and a
`wowinterface` job like the Wago one. Until then, upload each tagged zip there by hand.

Only the last job holds `contents: write`; the build and test job is read only. If a run fails,
fix the cause, delete the tag (`git push --delete origin addon-v<version>` and `git tag -d`), and tag
again. If only the CurseForge or Wago job fails, inspect that project's files page before retrying:
an interrupted response can still mean the upload succeeded. Do not recreate an already published
GitHub release or re-upload an existing CurseForge or Wago file. The CurseForge upload prints the file ID on success.

## Daily addon releases

Eight addon versions (0.3.36 to 0.3.43) went out in six days, each straight to every CurseForge player, and some
fixes broke other features. From now on the addon follows one routine a day. Times are Arizona time
(UTC-7 all year, no daylight saving).

1. **Cut-off at 12:00.** Addon fixes merged before 12:00 go into that day's Alpha. Anything merged later waits
   for the next day's Alpha. At most one Alpha and one public release a day.
2. **A test with every fix.** Every `fix(addon)` pull request adds or changes a test under `addon/tests/` that
   fails without the fix. When only the live client can show the bug, the pull request adds a row to the
   [smoke check](addon-smoke-check.md) instead, and says so under "How you tested it".
3. **Alpha first.** The day's build goes to testers as a GitHub pre-release (the nightly build, see
   [Nightly](#nightly)), never to CurseForge or Wago. Testers install it from the pre-release zip or with WowUp.
4. **24 hours, then public.** An Alpha goes public only when it has been out for 24 hours with no new report
   against its version, and the [smoke check](addon-smoke-check.md) has passed on it. A new report against
   the Alpha stops it; the fix goes into a later Alpha and the 24 hours start again from that build.
5. **The public release is the Alpha that was tested.** Make the release pull request ([Stable release](#stable-release),
   without the `Release channel: Alpha` line) from the Alpha's commit, not from a newer `main`:

   ```bash
   git fetch origin
   git checkout -b release/addon-<version> <alpha commit sha>
   # bump the version, package, move the changelog entries, as in Stable release
   ```

   Paste the smoke check record into the pull request. Tag that pull request's head commit, then merge it so
   `main` carries the new version. A public tag now always means "public": do not tag Alphas any more, because
   every tag reaches all CurseForge players.
6. **Version on every report.** A report is triaged only with the addon version it broke on
   (`/everloot version`, or the bug form's version field). Triage writes `Broke in: <version>` and, when known,
   `Last good: <version>` in the issue. Each version's release notes link the reports it fixes.

### Rollback

When a public release breaks something players depend on:

1. Edit its GitHub release notes to name the problem and the last good version, so players and testers
   can see it.
2. Release the last good addon code under a new, higher version (players' addon managers do not install
   lower versions):

   ```bash
   git fetch origin --tags
   git checkout -b fix/addon-rollback-<new version> origin/main
   git restore --source addon-v<last good version> --staged --worktree -- addon/   # also removes files added since
   # set <new version> in addon/Everloot.toc and addon/core.lua, then package and add a changelog section
   # that says "Rolls back to <last good version> because <problem>"
   ```

   Open it as `fix(addon): roll back to <last good version>`. It skips the 24-hour Alpha (it is code that
   was already public), but runs the smoke check before the tag.
3. Fix the real problem in a normal pull request that goes through the daily routine.

Do not delete a published GitHub release or CurseForge file to roll back; publish the rollback version instead.

### Proposed workflow changes (not in place yet)

These need the maintainer's approval and are not part of this document's routine until they merge:

- **Turn the nightly back on and move it to the cut-off.** The Nightly workflow is switched off in the
  repository's Actions settings. Turn it on and change its schedule from `17 6 * * *` to `30 19 * * *`
  (12:30 Arizona), so each Alpha holds exactly what merged before 12:00. Until then, run it by hand after
  12:00 (Actions, Nightly, Run workflow).
- **A test-or-smoke-row check.** A pull request check that fails a `fix(addon)` pull request that changes
  nothing under `addon/tests/` and does not add a row to `docs/addon-smoke-check.md`, with a label
  (for example `no-test-possible`) a maintainer can set to skip it.
- **Optional: keep tagged Alphas off CurseForge.** If tagged Alphas come back, the CurseForge upload should
  skip a version whose notes carry `Release channel: Alpha` (today it uploads it as a normal Release file).

## Release gates

Some addon code is merged before a release may carry it. Its switch in `addon/core.lua` stays `false` on `main`, so the
nightly (built from `main`) and any tag leave it out, and an addon test checks the code does nothing while it is off.
The release pull request that ships it sets the switch to `true`, after the steps in its row. Its server side waits on
a site switch that stays unset until then; unset, the site answers as it did before the code was merged.

| Switch | What it holds back | Before setting it to `true` |
|---|---|---|
| `E.RUN_RECORDS` | Boss pull timing on `encounter`, `instance_run` and the `pulls` module (`pull_summary`). Off, `addon/tests/pulls_contract.py` requires the saved file, chat, `/everloot status`, commands and events to equal `main`'s (`addon/tests/fixtures/gate_off_main.json`). Site switch: `EVERLOOT_PULL_SUMMARIES`; unset, intake parses as before (timing fields dropped, the two kinds unknown) and the Desktop App and command-line uploader keep those rows unsent until a receipt says `runRecords: true`. Retention runs either way. | The live probes in section 8 of `docs/design/specs/2026-11-02-pull-and-run-records-design.md`; `supabase/migrations/20261102130000_pull_summaries.sql` applied; `EVERLOOT_PULL_SUMMARIES=1` deployed for the Worker before the addon release |

## Nightly

The nightly workflow runs daily at 06:17 UTC and on demand (Actions, Nightly, Run workflow; tick
"force" to build with no new commits).

- It skips the day when `main` has no commits since the last `nightly-*` tag.
- The version is the next patch version with a suffix, for example `0.3.1-nightly.20261018.57`. The
  tag is `nightly-20261018.57` and the release is named `Everloot Nightly <version> (<short sha>)`,
  marked pre-release.
- It runs the addon tests on `main` as committed, then stamps the version into the TOC and
  `core.lua` of the runner's copy only. Nothing is committed. `core.lua` gets the short form
  (`0.3.1-nightly`) because the upload intake accepts at most 20 characters in `addonVersion`.
- The build checks out trusted `main` directly and refuses to continue if it moved after planning.
  Re-run the workflow to plan a fresh revision; never publish an archive under a mismatched commit.
- Assets: the addon zip and `SHA256SUMS`. A knowledge-base release is not attached: building one
  needs the 600 MB wiki dump, which is not cheap in CI.
- The notes are GitHub's generated list since the previous nightly (or the last stable tag).
- It keeps the newest 5 nightly pre-releases and deletes older ones with their tags, so the stable addon
  and desktop releases stay near the top of the releases page.

A nightly is untested in the live client. Treat it as a way to try what is merged, and report problems
with the version from `/everloot version`.

## Protocol (`@everloot/protocol`)

The package in `packages/protocol` is versioned on its own (semver: a new kind, field or tool is a
minor release; removing or renaming anything, making a field required or tightening a limit is a major
release). `scripts/check-semver.ts` holds every pull request to that rule by comparing the committed
`schema/` folder with the latest published tarball; until the first publish it only says so and passes.

To release:

1. Bump `version` in `packages/protocol/package.json`.
2. In `packages/protocol/CHANGELOG.md`, move the `[Unreleased]` entries under `## [<version>] - <date>`.
3. Merge. Then, on `main`:

   ```
   git tag -a protocol-v<version> -m "Everloot protocol <version>"
   git push origin protocol-v<version>
   ```

`protocol-publish.yml` checks that the tag, `package.json` and the changelog agree, runs the tests, the
build, the committed-files check and the semver check, publishes to npm with provenance (skipped when
that version is already there) and opens a GitHub release named after the tag.

The first version goes out by hand, because npm's trusted publishing is configured on an existing
package: on a clean checkout of `main`, `cd packages/protocol && npm ci && npm run build && git diff
--exit-code && npm publish --access public`. Then, on npmjs.com, set the package's trusted publisher to
GitHub Actions, organization `Everloot`, repository `everloot`, workflow `protocol-publish.yml`. From then
on a tag is enough.

## MCP server

The public MCP server (`https://everloot.app/mcp/public`, code in `kb/src/mcp-server.ts`) is served by the
site's Worker, so its code ships with every site deploy. Its version is a separate thing: it is what the
server reports on `initialize`, what the server card at `/.well-known/mcp/server-card.json` says, and what
the MCP registry lists. The version is written in three files, and all three must carry the same number:

| File | Field |
|---|---|
| `server.json` (repository root, the registry's manifest) | `version` |
| `web/public/.well-known/mcp/server-card.json` (served by the site, byte for byte the same as `server.json`) | `version` |
| `kb/src/mcp-server.ts` | `SERVER_VERSION` |

`web/src/lib/mcp-listing.test.ts` fails when they differ, so a bump that misses one does not pass checks.

To release a version:

1. On a branch, bump the three values together in one pull request (scope `mcp`), with the tool or
   description change that earns the bump. Merge it. The merge touches `web/` and `kb/`, so
   `deploy-worker.yml` deploys the site once the Release checks pass.
2. Wait for that deploy. Registry versions are immutable, so do not publish a version the live server
   does not report yet. Check the live card:

   ```sh
   curl -s https://everloot.app/.well-known/mcp/server-card.json | grep '"version"'
   ```

3. From a clean checkout of `main`, publish to the registry with the maintainer's key (an Ed25519 key kept
   outside the repository; the public half is `web/public/.well-known/mcp-registry-auth`, which is how
   the registry proves the `app.everloot` namespace):

   ```sh
   mcp-publisher validate
   mcp-publisher login http --domain everloot.app --private-key <maintainer key, raw hex>
   mcp-publisher publish
   ```

   `docs/2026-10-18-mcp-listings.md` (section 1) has the exact `login` line and the other listings
   (connector directories, which the owner updates from their portals) that reuse the same text.

Then verify:

- The registry lists the new version:
  `curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=app.everloot"`.
- The live server reports it: an `initialize` against `https://everloot.app/mcp/public` returns
  `serverInfo.version` equal to the number in the three files, and `tools/list` still returns every tool.
- The registry is in preview and may reset; a version already published cannot be changed, so a mistake
  is fixed by the next bump, not by republishing.

**Container image.** `.github/workflows/mcp-image.yml` is manual (Actions, MCP release image, Run
workflow). It downloads the pinned knowledge release named in the workflow, checks its SHA-256, builds
`kb/Dockerfile` as a knowledge-only image and pushes it to GitHub Container Registry as
`everloot-mcp:<commit sha>` and `everloot-mcp:beta`. It does not touch the site, the registry or the
version files. To ship a newer knowledge release in the image, update the release name and hash in the
workflow first.

## Knowledge release (lore archive)

Unchanged: a maintainer builds it with `npm run kb -- snapshot`, checks it with
`npm run kb -- audit-sources` and publishes it to the site's storage. The site serves it from the D1
database `KNOWLEDGE_D1` (imported from the SQL that `web/scripts/cf-release-d1.mjs` writes), and
`KNOWLEDGE_RELEASE_SHA256` in `web/wrangler.jsonc` pins which release that is. See
[`kb/README.md`](../kb/README.md).

## Bulk export

The published data as files (see [`ROADMAP.md`](../ROADMAP.md) and the separate [open data export](OPEN_DATA.md)), built from the same loaders the JSON
API uses, so every row is one the API serves: the public corpus with per-install pseudonyms in place of install ids, drop rates and
measured zeros under the three-install rule, relations (observed and game-file, each labelled) and the
items of the build. One NDJSON file per dataset plus `index.json`, whose shape is `bulkIndex` in the
protocol (`/schema/api/bulkIndex.json`).

1. In `web/`, run `npm run export-bulk -- ../bulk-out` with `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the environment.
   The corpus needs all six; R2-only settings do not configure its upload index. Set
   `EVERLOOT_PUBLIC_INSTALL_KEY` (at least 32 characters) for per-install pseudonyms; it falls back to
   `EVERLOOT_CHARACTER_KEY`. Without either key, install ids are omitted. `EVERLOOT_GUILDS=1` also includes
   the public guild files; leave it unset to omit them. The export reads the cloud store, not
   `EVERLOOT_UPLOADS` or an implicit local uploads folder.
   It prints each file's rows, bytes and data class. If corpus settings are missing, it prints
   `corpus.ndjson omitted: missing` followed by their variable names (never their values); an unreadable
   corpus prints `corpus.ndjson omitted: corpus storage unreachable`. The file is left out of the index
   and `dataAsOf` is null; absent is not empty. A reachable corpus with zero public rows still produces
   a zero-row `corpus.ndjson`. Readable drop aggregates in R2 still export when the corpus index is unavailable.
2. Upload it: `node scripts/upload-bulk.mjs ../bulk-out` with `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY` and `BULK_BUCKET`. Every object is written create-only under a folder named
   by the export's `generatedAt`, data files first and the index last; then `latest.json` (the one
   object the script overwrites) points at that folder. A hash mismatch, or a file (or the index) that
   carries what looks like a local filesystem path, stops it before anything is sent.
3. Once (owner): a public R2 bucket of its own (for example `everloot-bulk`, never the uploads bucket)
   with a public address such as `data.everloot.app`, a write token scoped to that bucket, and
   `NEXT_PUBLIC_BULK_URL` set as a GitHub repository variable (read at build time by the deploy workflow). Until it is set, `/docs/api/data-files` says there is no bulk download yet.
   Add the bucket to the nightly backup mirror's read-only token.

## One-time repository settings

These are not in the repository:

- Upload a social preview image in Settings, General, Social preview. `web/` already generates a
  1200x630 card for the site itself; the repository card is separate.
- Make the `PR title` check a required status check on `main` if you want it to block merging.
