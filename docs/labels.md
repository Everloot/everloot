# Labels

Draft, 2026-12-03. The label set, and how labels map to the stages in [`PROCESS.md`](PROCESS.md).
Maintainers set labels; [`CONTRIBUTING.md`](../CONTRIBUTING.md#labels) lists the area labels.

## By stage

| Stage | Labels |
|---|---|
| Inbox | `needs-triage` (added by the forms and the Discord bridge) |
| Shaping | `needs-info` (waiting on the reporter), `needs-decision` (waiting on a product or data policy call) |
| Ready | `ready` (proposed), `good first issue`, `help wanted`, `night-shift` (small Ready items only) |
| Building, Review | none: an assignee or a linked pull request shows it |
| Release | none: the board's Release column shows it |
| Any stage | `blocked-on-owner` (proposed): waiting on a named owner action, such as an in-game check, prod SQL or a merge |
| Closed without work | `duplicate`, `invalid`, `wontfix`, `cant-reproduce` |

## Kind

| Label | Means |
|---|---|
| `bug` | Something does not work |
| `idea` | A feature idea from the issue form |
| `enhancement` | A planned improvement to something that exists |
| `planned` | Maintainers plan to build this idea; tags the Discord suggestion |
| `documentation` | Docs fixes |
| `question` | Further information is requested |
| `accessibility` | A barrier for people with disabilities |
| `spoiler` | Touches unreleased content found in game files |

## Area

`addon`, `web`, `kb`, `mcp`, `companion`, `desktop`, `protocol`, `tools`, `lore`, `game-data`, `data`,
`ecosystem`, `infra`, `security`, `privacy`, plus the theme labels `market-parity` and `cpu`. One area per
issue. The release notes group by area.

## Automation and state

| Label | Means |
|---|---|
| `confirmed` | A maintainer reproduced it |
| `known-issue` | Listed in Discord #known-issues |
| `from-discord` | Reported in the Discord forum |
| `site-down` | everloot.app failed its health check |
| `review:clean`, `review:changes` | The automated reviewer's verdict on a pull request |
| `dependencies`, `github_actions`, `javascript` | Dependabot pull requests |

## To add

`needs-triage` already exists (`FBCA04`), so two labels are new:

| Label | Proposed colour | Description |
|---|---|---|
| `blocked-on-owner` | `B60205` | Waiting on a named owner action: in-game check, prod SQL or merge |
| `ready` | `0E8A16` | Meets the definition of ready in docs/PROCESS.md; anyone can take it |

Creating labels is an owner action. Once they exist, `blocked-on-owner` and `ready` can be added to the
State list in [`CONTRIBUTING.md`](../CONTRIBUTING.md#labels).
