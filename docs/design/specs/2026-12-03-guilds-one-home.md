# Guilds: one home, one identity, one progression rule

Date: 2026-12-03. Status: approved by Carlos (design lane), built on `t3/guilds-one-home`. Supersedes
`2026-10-24-guild-board-design.md`. Closes the guild half of #1272.

## Why

Guilds lived in three places that never met. `/guilds` stacked a Blizzard directory table and an upload search table
with different columns under one box that searched them by two rules (the first word for one, the whole prefix for
the other), then a realm list, a two-install ladder and two cards. `/rankings` had its own "Find guild" box that sent
people back to `/guilds`, and three guild boards that ranked by two different progression rules. An addon guild had
its own page until the armory knew it. Under 30 human loads in 30 days reached `/guilds`; the boards on `/rankings`
draw more.

## What changes

**One home.** `/rankings#guilds` holds every guild thing: one search, the Gear and Guild progression boards, the
"Publish your guild" and "Guild families" cards, and the hide and methodology links. `/guilds` redirects there.

**One search.** A name prefix of 2 to 24 letters (single spaces between words allowed), matched against the whole
start of the name, case-insensitive. Text the rule refuses gets one sentence saying the rule. A realm menu filters the
search; a realm with no name lists the guilds the addon saw on it. Results are one list: each row is one guild and
links to its one page.

**One identity.** A guild is Blizzard's region + slug when the armory has read it. Addon data (members seen, agreed
kills, the officers' board) is keyed by realm + guild name and joins the Blizzard guild when:

- the realm gives the region (the realm map, else the `US1`/`EU2` word in the realm name);
- the guild name's slug equals the armory slug (`guildSlugOf`: lower case, spaces as hyphens);
- the realm's ruleset, when it names one, equals the armory row's ruleset. A ruleset the armory has no id for
  (Hardcore) joins nothing.

A guild only the addon knows keeps its realm + name key and shows "Not read from Blizzard yet", with a link to ask
for a read. The pure join is `kb/src/guild-identity.ts`; the web side supplies the realm mapping
(`lib/guild-merge.ts`).

Known failure modes, said in the code and here:

- **Renamed guild.** Blizzard keeps the guild id across a rename and the armory slug follows the new name; the addon's
  older rows keep the old name. Until the addon reports the new name the two do not join, and the old name shows as
  an addon-only guild.
- **Same name, two realms of one region and ruleset.** The armory has no realm, so both addon guilds join the one
  Blizzard guild. Forever has one realm per region and ruleset today, so this cannot happen yet.
- **A realm with no region word and no map line** joins nothing and stays addon-only.

**One guild page.** `/armory/<region>/guilds/<slug>` is the page. `/guilds/<realm>/<guild>` redirects to it (308)
when the join finds it; otherwise it renders the same page shell for an addon-only guild: the name, the realm, the
"Not read from Blizzard yet" state and the addon sections. On the armory page the addon sections come after
Blizzard's sections, each with its source caption, and every empty state is one sentence.

**One progression rule.** The linked-character rule (`kb/src/guild-progression.ts`: five members for a dungeon boss,
the raid size for a raid boss, forty for a world boss) is the ladder and the only "Progression" shown. Agreed kills
(two installs, `kb/src/guilds.ts`) become one line on the guild page: "Seen by the addon: N kills reported by
members." Before December 9 the guilds section says "Progression ladders start December 9." once.

The **Raid progress board is dropped**, not folded into the progression board with a raid filter: its numbers come
from the two-install rule this design retires as a ladder, and until raids open on December 9 a raid filter on the
linked board would show nothing. A raid filter can come once raids have kills.

## URLs

| Was | Now |
| --- | --- |
| `/guilds` | 308 to `/rankings#guilds` |
| `/guilds?q=<name>` | 308 to `/rankings?guild=<name>#guilds` |
| `/guilds/<realm>` (realm list) | 308 to `/rankings?realm=<realm>#guilds` |
| `/guilds/<realm>/<guild>`, armory knows it | 308 to `/armory/<region>/guilds/<slug>` (as before) |
| `/guilds/<realm>/<guild>`, addon only | 200, the guild page shell with the addon sections |
| `/armory/guilds`, `/armory?g=<name>` | 308 to `/rankings[?guild=<name>]#guilds` |
| `/guilds/<family>`, `/guilds/hide` | unchanged |

No guild address is in the sitemap (they never were); llms.txt names `/rankings#guilds`.

## Removed

- The `/guilds` page body: the Blizzard directory table with its sort, region and ruleset menus and paging, the
  upload search table, the per-instance two-install ladder and its first-kills table.
- The realm pages' own list (the realm filter on the search replaces it).
- The Raid progress board on `/rankings`, and the second "Find guild" box there.
- On the guild page: the agreed-kill instance cards and the activity table (now the one "Seen by the addon" line).
- `docs/PROGRESSION.md`'s "viewer-only, pending #1275" paragraph: the owner decision of 2026-11-20 made progression
  public (character boss kills, guild progression and the progression board); the rest of #1275 stays open.

## Out of scope

- The guild load and query layer (`lib/guilds.ts` internals, `guild-ladder-store.ts`, the directory SQL): the
  `t3/guilds-find-fast` lane.
- The in-game directory endpoint (`/api/progression/guilds`), Desktop, companion and the addon.
- The home page's guild ladder panel, which still reads the stored two-install ladder and says so on the panel (a
  kill counts when two members' addons report it, not the linked characters the Rankings board counts); its link
  now goes to `/rankings#guilds`. Moving it to the linked rule needs the ladder store, which the other lane owns.
- The MCP guild tools and the bulk export, which keep the two-install data under their own names.
- A paged directory of every Blizzard guild by item level: the Gear board shows the top ten; search finds the rest.
