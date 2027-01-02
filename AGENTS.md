# AGENTS.md

Guidance for coding agents and automated reviewers working in this repository. Contributor rules live in
[`CONTRIBUTING.md`](CONTRIBUTING.md), data rules in [`docs/DATA_POLICY.md`](docs/DATA_POLICY.md) and the
release steps in [`docs/RELEASING.md`](docs/RELEASING.md).

## Code Review Rules

### The addon never plays the character
- Flag addon code that adds a game action for the player: moving, targeting, casting, training, buying,
  bidding, posting, selling or moving items. The addon records what the player sees, shows information and uses
  only the game's addon API; that promise is what keeps it safe to install.
  Existing exceptions, documented in [`addon/README.md`](addon/README.md): the `/everloot vendor` and
  `/everloot mail` conveniences, each off until the player turns it on, and the merchant sell button the player
  presses. A pull request that adds another action needs the maintainer's decision recorded in it. Auction bidding
  and posting are never allowed, and neither is auction buying, with one exception the maintainer approved on
  2026-12-09 and 2026-12-22: `addon/modules/shopping_buy.lua` (issue #2142), gear only, one player click per listing, the
  player's own most-to-pay price checked right before it, and off until `E.SHOPPING_BUY` is set by a release.
  Safe path: read, record and show. Filling in a field that the player then submits with Blizzard's own button
  is the documented pattern (the Sell tab helpers in `addon/README.md`).

### Version numbers change only in release pull requests
- Flag a change to the addon version (`## Version:` in `addon/Everloot.toc`, `E.VERSION` in `addon/core.lua`)
  or the desktop app version (`desktop/package.json`) in a pull request that is not a release pull request.
  A stray bump publishes the wrong number on the next release.
  Safe path: add the change under `[Unreleased]` in `CHANGELOG.md`. The release pull request bumps the
  version, as `docs/RELEASING.md` describes.

### Game data is labelled and sourced
- Flag game data published on the site, API or MCP server without the label the data policy requires for it
  (for example *found in game files, unconfirmed* or *unconfirmed, seen by N player(s)*), or shown as confirmed
  before enough players agree. Also flag text, tables, data or links from another site that its entry in
  [`docs/sources/LEDGER.md`](docs/sources/LEDGER.md) and `docs/DATA_POLICY.md` does not allow, and any new
  source that is missing from the ledger. Each source's entry decides what may be used and whether it may be
  linked. For example, Warcraft Wiki names may be shown under the labelled wiki-name rules in the data policy;
  a "link only" site may be linked but nothing from it is stored; a "research only" site such as Icy Veins is
  neither copied nor linked from the product.
  Safe path: use the existing labels and agreement thresholds from `docs/DATA_POLICY.md`, follow the source's
  ledger entry for use and linking, and add a new source to the ledger in the same pull request.
