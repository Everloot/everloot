# Open Source Addons implementation plan

**Goal** Deliver the approved Polestar project page, contributor rankings, search and opt-in player credit.

**Design** Polestar pilot and browser walkthrough approved on 2026-12-01. Use monthly UTC seasons, the T3 Tracker's event weights, a separate bot board, and verified GitHub credit controlled from Settings.

## Data and scoring

- [x] Add a service-only monthly snapshot and an opt-in tied to a specific linked GitHub account. Join current consent at read time. Include a selected linked character only while its public visibility allows it.
- [x] Fetch public GitHub activity in the scheduled worker. Score deduplicated event IDs and keep the last complete snapshot if GitHub fails. Refresh the previous season during the rollover window.
- [x] Verify weights, caps, UTC boundaries, active streaks, and a failed refresh.

## Project, rankings, and search

- [x] Publish the Polestar project layout around real release information, contributor activity, useful links, and the season board. Reuse the project model for other approved ecosystem entries.
- [x] Add the Rankings entry, season/project/contributor filters, and Addons search results and suggestions. Keep project links canonical and preserve install and guide entry points.
- [x] Verify no data and unavailable data render separately and the search type remains out of the game API.

## Settings and player profiles

- [x] Let the signed-in account select a verified GitHub login and optionally a public linked character. Add a public credit section and an explicit hide control.
- [x] Verify revocation, private profile, hidden character, account switch, unlink and relink. Keep publication surfaces out of shared edge cache.
- [x] Run web tests and typecheck, check migration constraints against PostgreSQL, and document migration-first release configuration.
