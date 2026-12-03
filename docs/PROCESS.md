# How work flows

Draft, 2026-12-03. How an idea becomes a release, who decides what, and where each record lives.
How to write code, sign commits and title pull requests is in [`CONTRIBUTING.md`](../CONTRIBUTING.md).
How each part ships is in [`RELEASING.md`](RELEASING.md). This page does not repeat either.

## The path

```
Idea -> Discussion or issue -> triage -> Ready -> lane -> review -> release train -> Done
```

1. **Idea.** Anyone can raise one. An open question goes in
   [Discussions](https://github.com/Everloot/everloot/discussions). A scoped bug or proposal goes in an issue,
   using its form. An idea from Discord or a private note links its evidence and reuses an existing issue
   when the player job is the same.
2. **Triage.** A maintainer reads new items, removes `needs-triage`, and adds one area label, one kind
   (`bug`, `idea`, `enhancement`) and any gate that applies (`needs-decision`, `blocked-on-owner`). A
   Discussion that turns into work gets one linked issue, and the Discussion gets a reply saying so.
3. **Ready.** An issue is Ready when it has all of these:
   - an evidence link: a report, screenshot, reproduction or upload;
   - a testable outcome: what a player or a test will see when it works;
   - a data policy line, if the change stores or shows new data ([`DATA_POLICY.md`](DATA_POLICY.md));
   - an appetite: S (half a day or less), M (two days or less) or L (a week or less);
   - a named owner for each gate it will meet, such as the in-game check or the release.

   Product and data policy gates are settled before Ready, not during the build.
4. **Lane.** One issue per lane. A lane ends in one pull request, or a short series of linked pull requests
   when one would be too large to review. `night-shift` is only for small Ready issues.
5. **Review.** Checks pass, the pull request says what changed and how it was tested, and a maintainer
   merges. Site and MCP changes are live after the merge. Addon and Desktop App changes wait for the train.
6. **Release train.** See below.
7. **Done.** The issue closes when the change has shipped, not when the pull request merges, for anything
   that ships on the train.

Parked work keeps its issue, says why it was parked, and leaves the board's active columns.

## Board

One GitHub Project holds the board. Its status column is:

| Status | Means |
|---|---|
| Inbox | New, not triaged |
| Shaping | Being scoped, or waiting on a product or data policy gate |
| Ready | Meets the definition above; anyone can take it |
| Building | A lane is working on it |
| Review | A pull request is open |
| Release | Merged, waiting for the train |
| Done | Shipped |
| Parked | Not now, with the reason on the issue |

Fields besides labels and assignees: Appetite (S, M, L), Gate (None, Product, Data policy, In-game,
Prod SQL, Merge), Gate since (a date) and Target train. The issue is the card; its pull requests attach to
it. Labels are listed in [`labels.md`](labels.md).

## Decision gates

A gate is a point where work stops until someone decides. Each gate has a type:

| Gate | What is decided | Who can clear it |
|---|---|---|
| Product | What the feature does and how it looks | Owner, or the coordinator under a standing default |
| Data policy | What data is stored or shown, and from where | Owner only |
| In-game acceptance | Whether the exact build works in the Forever client | Owner, or a named tester the owner trusts |
| Prod SQL | Applying a migration or a data change to production | Owner only |
| Merge | Merging a pull request that was held | Owner only |
| Funding | Ads, paid tiers, partner keys, donations | Owner only |

**Standing defaults.** A product choice that is reversible, such as a wording, a default setting that a
player can change, or the order of rows on a page, can carry a standing default that the owner approved
in advance. The coordinator may apply it and records that on the issue. Data policy, prod SQL, merge,
funding and in-game acceptance are never cleared by a default. If nobody decides, the scope stays parked
and current behaviour stays as it is.

## Weekly decision review

Once a week the coordinator prepares one page with at most five rows. Each row links its issue or pull
request, names its gate and the date the gate started, asks one question with its options, gives a
recommendation with its appetite, and states the default that applies if the row is not answered by the
cutoff. Rows are sorted by what unblocks the next train, then by age.

The owner approves, changes or parks each row. The coordinator records the answer and the date on the
linked issue or pull request the same day, and the row leaves the page. Items over the five-row limit wait
for the next week.

## Release train

Addon and Desktop App releases leave on one fixed weekly slot. The site keeps deploying on every merge.

Before the slot:

- freeze the exact candidate: the addon zip, the Desktop App build, or both when they must pair;
- write a short smoke script: the in-game steps that prove the release's main changes work.

In the release pull request, record:

- the version and the commit;
- the SHA-256 of each archive;
- the game build it was checked on;
- each smoke step that ran, and its result.

A change whose in-game check did not happen rolls to the next train. A release can still go out as an
**Alpha** without the check, with the owner's approval, when the changelog section names the checks still
owed. [`RELEASING.md`](RELEASING.md) has the Alpha steps.

## Where things live

| Record | Where |
|---|---|
| Issues, pull requests, labels, the board, releases | GitHub, public |
| Decisions, once made | A comment on the linked issue or pull request, public |
| Evidence that cannot be public: logs, screenshots with account details, raw uploads | The maintainers' private notes |
| Lane receipts: outcome, proof, gate, owner, next step, 250 words at most | The maintainers' private notes, linked from the issue by summary |
| The weekly decision page | The maintainers' private notes |

Public state belongs on GitHub. If a decision or a shipped change is only in private notes, it is not
finished until the issue says so.

## Measures

Checked each week, on the same page as the decisions:

- items waiting on the owner, and the age of the oldest;
- decisions made that week;
- days from Ready to release for what shipped;
- the train's recorded in-game result.
