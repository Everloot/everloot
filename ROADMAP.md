# Roadmap

What we are working on, and what you can pick up. Open work is in the
[issues](https://github.com/Everloot/everloot/issues); those labelled `good first issue` and
`help wanted` are open for anyone. How an idea becomes a release is in [`docs/PROCESS.md`](docs/PROCESS.md).

Two documents hold the detail. The architecture is described in
[#57, the north star](https://github.com/Everloot/everloot/issues/57): one game-data layer keyed by
in-game ID, a player-data pipeline, a public read API with access tiers, community data packs, an addon
directory, a shared visual kit, then ads and apps. The backlog is in
[`docs/2026-10-28-platform-gap-register.md`](docs/2026-10-28-platform-gap-register.md), with an ID per
item (`REL-01`, `CF-04`, `HUB-P01` and so on) that issues and pull requests can cite.
What has shipped is in [`CHANGELOG.md`](CHANGELOG.md). Version numbers here can lag; the
[releases page](https://github.com/Everloot/everloot/releases) is always current.

## Now (as of 2026-12-03)

- **Addon 0.3.35 Alpha** (2026-12-03), on [CurseForge](https://www.curseforge.com/wow/addons/everloot) and the
  [releases page](https://github.com/Everloot/everloot/releases), with a nightly pre-release built from `main`.
  Alpha means the exact release archive has not yet been checked in the Forever client; the release notes say
  which checks are owed. 0.3.36 is drafted in [#1729](https://github.com/Everloot/everloot/pull/1729) and waits
  on its live checks.
- **Everloot Desktop App 0.1.25** (2026-12-03), unsigned builds for Windows, macOS and Linux, paired with
  addon 0.3.35. It keeps the addon up to date, writes the house-scoped price file and sends private sync for
  the characters you linked.
- **Raids open on 2026-12-09.** Three things start then: guild progression ladders from member boss kills,
  boss pull timing on raid pages, and observed raid loot from addon uploads. None of them has data before
  the first raid nights, and guild raid clears from Blizzard's encounter data get re-checked after that date.
- **Community auction scans.** Scans paused on 2026-11-20 when the game stopped reporting realm names. 0.3.35
  scans again under the new realm labels, but only Horde PvP data has come in so far, and the old and new
  labels for the same market are not joined yet.
- **Decisions waiting.** Issues labelled
  [`needs-decision`](https://github.com/Everloot/everloot/issues?q=is%3Aissue+is%3Aopen+label%3Aneeds-decision)
  wait on a maintainer call, among them alt item counts on tooltips
  ([#1131](https://github.com/Everloot/everloot/issues/1131)) and sync as the default path
  ([#1275](https://github.com/Everloot/everloot/issues/1275)).
- **Data from players.** Wrong data reports ([#8](https://github.com/Everloot/everloot/issues/8)), damaged lore
  pages ([#7](https://github.com/Everloot/everloot/issues/7)) and lost auction deposits
  ([#6](https://github.com/Everloot/everloot/issues/6)).

### Shipped since launch

Each is dated in [`CHANGELOG.md`](CHANGELOG.md).

- **Addon 0.3.22 to 0.3.35.** The window rebuilt around Home, Gold, Collection, Professions and Settings, with a
  gold ledger that stays on your computer (0.3.22, 0.3.30).
- **Choosing what the addon does.** A first-run choice between everything and collecting data only, and a
  lighter addon that stopped recording gear, talents and other character data (0.3.24).
- **Auction house tools in the addon.** Shopping lists with price caps and Open in Buy, prices per house, a
  scan progress bar, and disenchant-or-sell advice on tooltips (0.3.23 to 0.3.30).
- **Crafting.** Materials cost and profit per recipe in the Professions window (0.3.31), batch plans, and
  suggested next crafts and training stops (0.3.35).
- **Travel and cooldowns.** A flight path bar with flight times (0.3.26, 0.3.28) and profession cooldowns
  across your characters (0.3.34).
- **Desktop App 0.1.21 to 0.1.25.** Per-house price files, raid lockout and boss kill sync, lifetime gold
  sync, and house-scoped price history.
- **The armory.** Character sheets, compare, guild pages, players and guild directories, rankings and
  play-history boards, from Blizzard's API (site rounds from 2026-11-25 to 2026-11-28, from
  [#1500](https://github.com/Everloot/everloot/pull/1500)).
- **Database depth.** Dungeon, raid and boss pages with loot, typo-tolerant search, hunter pets, holidays,
  saved talent builds with per-rank amounts, gathering guides, and per-entity build changes.
- **A lighter site.** Worker memory and CPU cuts on item, auction and armory pages.
- **Built but switched off.** Comments and screenshots on entity pages are merged and wait on a maintainer
  decision and their database migrations.

## Next

In the order [#57](https://github.com/Everloot/everloot/issues/57) sets, with where each stands:

1. **One game-data layer.** Everything keyed by in-game ID plus game version and build. In progress: pages
   are build-stamped and per-entity changes are shown. Item names from the client's hotfix cache are merged
   ([#1630](https://github.com/Everloot/everloot/pull/1630)) but the data is not uploaded yet, and item
   first-seen builds ([#1551](https://github.com/Everloot/everloot/pull/1551)) wait on a data policy decision.
2. **The player-data pipeline.** Upload, validation, raw storage, then normalized output. Running: uploads,
   the three-install rule and drop rates are live. Open: removing stored sample-upload rows, and whether sync
   becomes the default path ([#1275](https://github.com/Everloot/everloot/issues/1275)).
3. **The public read API and its tiers.** The free tier (site, apps, MCP, tooltips) is live, read-only and rate
   limited. Partner keys are parked until a partner tier is decided.
4. **Community data packs.** Not started: the format is not written yet. Sharing observed data with
   [Polestar](https://github.com/fitzforge/polestar) ([#9](https://github.com/Everloot/everloot/issues/9)) is
   still open; Polestar Recorder files can already be uploaded.
5. **The addon directory.** Partly done: `/addons` lists approved addons. The ranking and listing rules page
   ([#988](https://github.com/Everloot/everloot/issues/988)) and the listing form
   ([#950](https://github.com/Everloot/everloot/issues/950)) are open.
6. **The visual kit.** Shared spell icon, talent tree, class colours and item-quality borders. Not tracked as
   its own issue; its state was not checked on 2026-12-03.

Also next:

- **Open data.** The export is built ([`docs/OPEN_DATA.md`](docs/OPEN_DATA.md)), but `/database/download`
  answers scripts with a challenge page, and an export for build 71139 is not confirmed
  ([#1041](https://github.com/Everloot/everloot/issues/1041)).
- **A newer lore archive**, if the Warcraft Wiki allows a current dump
  ([#1280](https://github.com/Everloot/everloot/issues/1280)).

## Later

- **No ads for now.** Ads stay off. The free key for AH Ledger's auction data depends on that, so turning ads
  on means renegotiating that key first. If ads ever come, they follow
  [#57](https://github.com/Everloot/everloot/issues/57): our own pages only, no paywall, none on pages with
  Blizzard art.
- **Mobile apps.** A private iOS base exists; Android is not started. The idea is the database, the talent
  calculator and the raid builder in your pocket, free like the site, with an account only for sync. Nothing
  is scheduled.
- Recipe windows from real crafts, and the gaps listed in
  [`docs/sources/source-catalog.md`](docs/sources/source-catalog.md).
