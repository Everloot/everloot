# kb/guides/: Everloot's guides

**Licence: CC BY-SA 4.0**, like the wiki pages and the news posts. The guides in this folder are content, not
code: they are under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), not the AGPL that covers the
rest of the repository. Game facts a guide names stay Blizzard's.

A guide is Everloot's own advice on one talent plan for one class: who it is for, why it fits an activity, how to
play it and what we do not know yet. It is reviewed before it is published. The site's guide reader returns published
guides only; a draft, or a file that breaks the rules below, is shown nowhere. The contract behind these rules,
versions and history included, is in [docs/GUIDES.md](../../docs/GUIDES.md).

## A guide

One file per guide, `<slug>.md`, Markdown with YAML front matter. Not MDX: a guide holds text and references, never
code.

```yaml
---
id: 1                         # stable, never reused
slug: mage-leveling           # the file name and the address, /guides/mage-leveling; kept once published; never write
version: 1                    # the version this file holds
status: draft                 # draft guides are not shown on the site
title: Mage leveling
summary: "One or two sentences in our own words, shown under the title and as the search snippet."
classSlug: mage               # warrior, paladin, hunter, rogue, priest, shaman, mage, warlock or druid
activity: leveling            # leveling, dungeons or raids
roles: [damage]               # the roles the plan is written for: tank, healer, damage
levels: { from: 10, to: 60 }  # the levels the guide covers
code: EL1-mage-...            # the first talent set: the plan= value of a calculator link
order: O1p-...                # optional: that set's spend order, the order= value
code2: EL1-mage-...           # optional: the second talent set (plan2=)
order2: O1p-...               # optional: the second set's spend order (order2=)
author: Your Name             # who wrote it, as the page names them
reviewed: null                # published guides: { by, on, build } from the person who reviewed this version
sources: []                   # [{ title, url, checkedOn }]: Blizzard's posts, each cited in the body
history: []                   # every published version: [{ version, on, by, build, note }]
---
```

Quote a title or summary that holds a colon and a space, such as "WoW: Forever", or YAML reads it as a nested field
and the check refuses the file.

The body has four `##` sections, in this order: "Who it is for", "Why this plan", "How to play it" and "What we do
not know yet". `###` subsections, lists, `>` quotes and pipe tables (see "Tables" below) work inside them. Inside a text run, `[text](https://…)` and
`[text](/database/items)` make links, and these tokens link to the database and the wiki:

| Token | Renders |
|---|---|
| `{item:N}`, `{npc:N}`, `{quest:N}`, `{zone:N}`, `{faction:N}` | the entity's name, linked to its database page |
| `[[slug]]` | a link to a wiki page |

### Tables

An ordinary Markdown pipe table fits a small grid of facts inside a section. It is a header row, a separator line,
then one line per data row. An optional caption is a line that starts with `Table:`, on the line directly under the
last row, with no blank line between:

```markdown
| Where | What to bring |
|---|---|
| [[deadmines]] | {item:N}, and why |
| {zone:N} | A reason in our own words |
Table: The first two stops, with what to bring to each
```

- **Cells hold what a paragraph holds:** plain words, `{item:N}` and the other tokens, `[[slug]]`, `[text](url)` links,
  `**bold**` and `*emphasis*`. Write `\|` for a pipe inside a cell. A cell may be left empty.
- **Every column has a name:** header cells cannot be empty. The separator line has one `---` per column (`:---`,
  `:---:` and `---:` are accepted; the site does not align columns by them).
- **Every row is as wide as the header,** and there is at least one data row.
- **A caption is one paragraph of plain text,** with the same tokens and links. It becomes the table's `<caption>`.
  Only a `Table:` line directly under the last row is a caption. After a blank line, a line that starts `Table:` is
  an ordinary paragraph.
- **A table needs its own lines.** Start a table after a blank line or directly under a paragraph; a line that starts
  with `|` always begins a table, even in the middle of a paragraph (the paragraph ends above it and does not run on
  into the table). A sentence with a `|` in the middle of it is still a sentence.
- **Images are not supported in a cell.**

The check fails a table that breaks a rule (a missing separator line, a row with too few or too many cells, no data
rows, an empty header cell) and names its line. Tokens and links in the cells and the caption are checked like any
other, including the rule that a link off the site is a listed source. A table's words do not count toward the 150
words of prose, nor make a section "have words of its own". Numbers in a cell are fine, as in the prose; the reviewer
checks each one. The guide writer on the site runs the same check, so a table there passes or fails the same way. On the
site the table is a real `<table>` with column headers and the caption, inside a box that scrolls sideways when the
columns are wider than the page.

## Rules

- **Our own words, reviewed.** A guide names its writer in `author`. A published guide records its review in
  `reviewed`: who read this version, on which day, against which game build. Only someone who actually reviewed it is
  named there. No AI tool credits.
- **The plan fits the tree.** Each code is the guide's class and places on the class's talent tree exactly as
  written: every talent is on the tree, every rank is within its maximum and the point rules allow every point. It
  spends no more points than the levels give, and its last point arrives by `levels.to`.
- **Only a planned order is published.** An order is checked point by point against the tree. A published guide
  carries only an order a player planned in the calculator (`O1p-`). An order a tool generated (`O1g-`) may sit in a
  draft while it is written, but is never published. A guide without an order is valid, and readers show its order
  as unknown.
- **The plan lives in the front matter.** A link in the body does not carry `plan=`, `plan2=`, `order=` or `order2=`,
  and is not a build link (`/tools/talents/<class>/b/…`, `/b/…`): a guide's plan is its code and order, which the
  check reads.
- **Evidence next to the claim.** Sources are Blizzard's own posts (worldofwarcraft.blizzard.com,
  news.blizzard.com, the US and EU forums). Each one records the day it was checked and is linked in the body where
  the claim it supports is made. Every link off the site is a listed source. Everything else a guide says comes from
  Everloot's own data, linked on the site, such as a database page or the `/changes` page of a Blizzard post shown
  there; other sites' guides are not sources. Numbers in the text are fine, and the reviewer checks each one.
- **Each section says something.** On a published guide, every section has words of our own, not only a quote, and
  the guide has at least 150 words of its own prose in all. The 150 words are a floor, not a target.
- **Links name real pages.** `[[slug]]`, `[text](/wiki/slug)` and `[text](/guides/slug)` name pages that exist, and a
  published guide links only to published pages.
- **Published versions stay as they were.** Any change to a published guide is a new version: raise `version`, add
  its entry to `history` with its review, and update `reviewed` to match. History only grows. To withdraw a guide,
  set `status: draft`; a guide that has been published is never deleted and keeps its slug.
- **A draft on main is off the site.** A file holds one version, and readers go by its status. A revision merged as
  `status: draft` takes the published version down until the revision is published, so keep a revision on its branch
  until it is reviewed, then merge it as published. Set a published guide to draft only to withdraw it.
- No private paths, internal names or workspace folders.

## Check a guide

From `kb/`:

    npx vitest run test/guides.test.ts
    npm run kb -- guide-check --previous <a copy of kb/guides from before your change>

The test runs the guide check on every committed guide, so a problem fails kb's tests and CI. Each problem names the
file and the line. The rules under "Published versions stay as they were" compare a change with the guides before it,
so they run only where the check is given that copy: CI's guide-check step gives it `kb/guides` as it was at the pull
request's base.

Every guide is reviewed like code: the check passes, and the person named in `reviewed` has read it before it merges
as published.

## The class chooser's files

Two YAML files in this folder feed the class chooser at `/classes/choose`. They are not guides, and the guide reader
skips them. Like the guides they are content under CC BY-SA 4.0, and the game facts they name stay Blizzard's.

- `class-roles.yaml` holds facts only: the roles Blizzard's race and class article gives each class, each with what it
  says in our words, and the races that can be each class. A role is listed only where that source says the class
  does it, never worked out from a talent tree. The races are the site's copy of the same article's tables, and a test
  holds them equal.
- `class-chooser.yaml` holds Everloot's editorial choices: the questions, their answers and the weight each answer
  gives a class (1, 2 or 3), with why. An answer that names a role weighs the classes `class-roles.yaml` gives that
  role. Its `readings` may also weigh a class the source describes without naming the role, by our reading of the
  description: the page labels each one as Everloot's reading, and a reading never repeats a role the facts give. A
  weight leans toward a class; it never measures one or names a best class.

Each file carries its own review:

```yaml
status: draft      # draft, or reviewed once someone has reviewed this version
version: 1
reviewer: ""       # who reviewed this version; empty while the file is a draft
reviewedOn: null   # the day they did, YYYY-MM-DD; null while the file is a draft
```

The check refuses a file marked reviewed that names no reviewer or no date, a draft that names either, and a review
dated after today. Only the person who reviewed a version is named there. A reviewed version stays as it was: any
change to it, a new review included, is a new version, so raise `version` and either have the new version reviewed
or set it back to draft until it is. A new version never carries the old review, even when nothing else changed, and
versions never go down, drafts included. A reviewed file is never deleted or renamed; to withdraw it, set it back to
draft. While either file is a draft, the page says so first and stays out of search, and no other page on the site
links to it.

From `kb/`, `npx vitest run test/class-chooser.test.ts` checks the committed files, and `npm run kb -- guide-check
--previous <a copy of kb/guides from before your change>` checks them with the guides and holds a reviewed file to
its copy. CI's guide-check step gives it `kb/guides` as it was at the pull request's base, these files included.
