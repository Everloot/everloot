# Character and roster progression

`kb/src/progression.ts` is a pure, lifetime progression model. It reads the same
checked-in client encounter extract, map names and map entrances as the instance
table generator. The player agreement snapshot is its own (`addon/data/agreed-instances.json`):
the addon's Collection ships a newer one (`addon/data/collection-instances.json`). It intentionally keeps entries that the
addon's agreement filter leaves out, including test maps. This checkout has 41
encounter-bearing instance IDs, not the 62 described in the original brief.

Order is Dungeons, Raids, World bosses, then the instance order in the files
(numeric map ID); bosses retain file order, deduplicated by encounter ID. An entry
without a known name prints its map ID. An entry without a known type sits in
Dungeons with an explicit type-unconfirmed label. World-boss groups and their
unconfirmed meaning match `web/scripts/build-instance-data.ts`.

`progressionCatalogue(facts)` marks an instance open when any public upload reports
its entrance or a successful encounter. This is evidence of observation, not
agreement on a name, position or boss list. Wipes do not count. Without evidence it
says "not seen open yet"; if public storage failed (`facts === null`), availability
is unknown. Private histories never contribute to public availability.

`characterProgression(catalogue, kills)` counts distinct encounters within each map
across all difficulties. States are cleared (all bosses), partial (some), none
(known history, no matching kills), and no data (no permitted history). The newest
matching kill day is UTC. Null history differs from an empty array.
`rosterProgression(catalogue, roster)` lists members per state and counts cleared
and partial members without treating missing history as zero progress.

## Loaders and privacy

`loadCharacterProgression(region, slug)` in `web/src/lib/progression.ts` is a
request-scoped loader for the character sheet. It returns `instances` and `links`
only for instance pages the existing route can serve. It does not cache private
results. Failed reads keep the complete catalogue with no character data.

Issue [#1275](https://github.com/Everloot/everloot/issues/1275) was open when this
feature was first built, and boss history was then private to the signed-in owner.
The owner decision of 2026-11-20 answered #1275 for progression only: a linked
character's synced boss kills show on its Progress tab to every viewer, a guild's
progression counts its roster's synced kills under the thresholds below, and the
guild progression board on /rankings is public. The hide tools still remove a
character or a guild, and a frozen link, a character no longer visible or linked,
or a missing capture still gives no history. The rest of #1275 (account import, a
defaults-on consent screen, gold sync) stays open and undecided. Blizzard's API
gives no encounter data for Forever; the histories are the Everloot addon's own
uploads.

## Guild completion and score

`kb/src/guild-progression.ts` counts a boss when at least N distinct roster
characters hold that encounter in that map. Dungeons need 5, world bosses 40,
and raids use `RAID_SIZES`. Repeated kills and difficulties do not add members.
Unreadable histories count as not holding the kill. All bosses counted means
cleared, some means partial, and zero means none (including an empty instance).
Unknown instance types and unknown raid sizes never count.

The hand-kept map-id table cites Blizzard's raid overview for Onyxia (249, 40).
It also announces Barrow Deeps (10) and Hyjal Summit (20), but this extract has
neither map id; adding an invented mapping would assign sizes to the wrong content.
Classic fallbacks are Molten Core (409, 40), Blackwing Lair (469, 40), Zul'Gurub
(309, 20), Ruins of Ahn'Qiraj (509, 20), Temple of Ahn'Qiraj (531, 40), and
Naxxramas (533, 40). The other Naxxramas map is a dungeon in the files, not this
classic raid. Scarlet Enclave (2856) is unknown. Future unknown raids stay null.

`guildProgressionScore(catalogue, rosterProgression)` gives N points per counted
boss and a clear bonus of total bosses times N. Only observed-open instances
score; not-seen-open and unavailable public facts earn zero. Worked example:
a cleared two-boss dungeon earns 2 x 5 + 2 x 5 = 20; one counted boss in an
incomplete 40-player raid earns 40. Together the score is 60. Member order and
kill order do not change the score. Historical kills need not be from the same run.

`loadGuildProgression` uses the same owner, consent and hide checks as character
progression and deduplicates roster characters. The dynamic guild page places its
section after the population summary and extends `ProgressionMatrix` with guild
counts and thresholds. Nothing private is put in a shared cache.

The hub's `loadGuildProgressionRanking` (`web/src/lib/progression.ts`) is public:
it reads every public linked history in the region from the store, groups them by
each character's armory guild, and ranks positive scores, descending with
region/slug ties, top 100, kept five minutes. Guild hides apply on every read,
outside that cache, to the guild's one identity (a hidden name covers the armory
guild of that name or slug in its region). The ranking is public by the owner
decision of 2026-11-20 on #1275 (above). This is the only guild ladder on /rankings
and the only "Progression" a guild page shows
(`docs/design/specs/2026-12-03-guilds-one-home.md`). The two-install agreed kills
(`kb/src/guilds.ts`) count a boss for a guild when the addons of two members
(two installs) report the kill. They show as one line on the guild page, "Seen by
the addon: N kills reported by members", stay behind the MCP guild tools, and
still fill the home page's "Guild ladder" panel, which says on the panel that it
counts kills two members' addons report, not the linked characters this ranking
counts.

## Release information

There is no complete release schedule in the repository. There is an existing
three-raid announcement in `kb/news/wow-forever-launch-week-checklist-nov-4.md`,
`kb/curated/blue-writeups/us-30552119.md` and the blue-post snapshot: Barrow Deeps,
Hyjal Summit and Onyxia's Lair on December 9. The matrix links the cited
[Blizzard raid overview](https://news.blizzard.com/en-us/article/24303009/world-of-warcraft-forever-raid-overviewlocations-raid-sizes-and-attunement)
separately. It does not manufacture dates or phases for any file entry, nor use a
date as evidence that an instance has opened. File presence can mean unused or
test content, as well as future content.
