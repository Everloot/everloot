# Question bank scoped to the game, 2026-12-17

Issue #2034, part of #1995. Follow-up to the "Bank scope" section of `question-gaps-2026-12-16.md`.

The bilingual bank samples wiki page categories, so many of its instance and zone subjects are not places in
WoW: Forever. `question-bank --in-game` now drops the wiki instance and zone subjects the committed game-data
files do not name. Without the flag the bank is unchanged, so both numbers can be reported.

## Result

Release `2026-11-01-everloot-public.sqlite`, `answer_sources` limit 8, offline (no player uploads). A real answer is
a question whose evidence answers what was asked (`question-eval`).

| Bank | Language | Questions | Real answers | Rate |
| --- | --- | ---: | ---: | ---: |
| Current | English | 3,752 | 2,249 | 59.94% |
| Current | Spanish | 3,708 | 2,233 | 60.22% |
| Current | Both | 7,460 | 4,482 | 60.08% |
| In-game | English | 3,460 | 2,237 | 64.65% |
| In-game | Spanish | 3,416 | 2,221 | 65.02% |
| In-game | Both | 6,876 | 4,458 | 64.83% |

Every question the in-game bank keeps gets the same answer as in the current bank (0 answer or evidence changes).
The scope filter removes questions. It does not recover answers. 24 of the 584 dropped questions (12 per language) had an
answer. All 24 ask about three titles that name a part or a guide of an instance the files do name (Deadmines walkthrough,
Scarlet Monastery Cathedral, Scarlet Monastery Library). The game-data files answered every one through that instance:
22 with file and wiki evidence, and the two Cathedral entrance questions (English and Spanish) with file evidence alone.
They are dropped because the files do not name the part or guide itself.

`--in-game` stops with an error when `map.json` or `client-places.json` is missing, or `map.json` has no entrances or
zones, rather than dropping every wiki place it cannot check.

## What counts as in the game

- **Instance**: `map.json` names its entrance.
- **Zone**: `map.json` names it as a released zone, or `client-places.json` names it as a subzone of a released
  zone. A subzone of a held-back zone does not count.
- Names match ignoring case and a leading "The".

The 2026-12-16 report checked zones against `map.json` zones only (3 of 60 in scope). Counting subzones keeps 20
of 60, such as Crossroads, Darkshire and Menethil Harbor, which the files name as places inside released zones.

`map.json` has no entrance name for some instances that `client-encounters.json` lists by map id, such as
Naxxramas (map 533). An instance like that is dropped. So the in-game bank can leave out a real Forever instance.
It never keeps a place the files do not name.

## Dropped per shape

60 wiki subjects per kind were sampled. 53 instances and 40 zones were dropped, 93 subjects and 584 questions in all.
English and Spanish drop the same subjects.

| Shape | Dropped questions | Examples |
| --- | ---: | --- |
| `where-is:wiki_instance` | 53 | `where-is:wiki_instance:10-player-heroic-mode`, `where-is:wiki_instance:25-player-heroic-mode`, `where-is:wiki_instance:5-player-heroic-mode`, `where-is:wiki_instance:aberrus-the-shadowed-crucible`, `where-is:wiki_instance:alterac-valley-tactical-overview` |
| `entrance:wiki_instance` | 53 | `entrance:wiki_instance:10-player-heroic-mode`, `entrance:wiki_instance:25-player-heroic-mode`, `entrance:wiki_instance:5-player-heroic-mode`, `entrance:wiki_instance:aberrus-the-shadowed-crucible`, `entrance:wiki_instance:alterac-valley-tactical-overview` |
| `level:wiki_instance` | 53 | `level:wiki_instance:10-player-heroic-mode`, `level:wiki_instance:25-player-heroic-mode`, `level:wiki_instance:5-player-heroic-mode`, `level:wiki_instance:aberrus-the-shadowed-crucible`, `level:wiki_instance:alterac-valley-tactical-overview` |
| `bosses:wiki_instance` | 53 | `bosses:wiki_instance:10-player-heroic-mode`, `bosses:wiki_instance:25-player-heroic-mode`, `bosses:wiki_instance:5-player-heroic-mode`, `bosses:wiki_instance:aberrus-the-shadowed-crucible`, `bosses:wiki_instance:alterac-valley-tactical-overview` |
| `where-is:wiki_zone` | 40 | `where-is:wiki_zone:7th-legion-front`, `where-is:wiki_zone:altar-of-shadows`, `where-is:wiki_zone:anglepoint-packing-district`, `where-is:wiki_zone:ashvane-encampment`, `where-is:wiki_zone:beastwatch` |
| `level:wiki_zone` | 40 | `level:wiki_zone:7th-legion-front`, `level:wiki_zone:altar-of-shadows`, `level:wiki_zone:anglepoint-packing-district`, `level:wiki_zone:ashvane-encampment`, `level:wiki_zone:beastwatch` |
| Same six shapes in Spanish (`es:`) | 292 | `es:where-is:wiki_instance:10-player-heroic-mode`, `es:entrance:wiki_instance:aberrus-the-shadowed-crucible`, `es:level:wiki_zone:7th-legion-front`, `es:bosses:wiki_instance:5-player-heroic-mode`, `es:where-is:wiki_zone:beastwatch` |

Kept: 7 instances (Blackrock Spire, Blackwing Lair, Maraudon, Molten Core, Razorfen Kraul, Ruins of Ahn'Qiraj,
Scarlet Monastery) and 20 zones.

## NPC, item and quest shapes

These kinds are kept as they are. The committed files cannot check them by name:

| Kind | Sampled | Can the files check it? | Result |
| --- | ---: | --- | --- |
| `wiki_npc` | 60 | Only for bosses. `client-encounters.json` names encounter bosses. Other NPCs are not named. | 0 of 60 are encounter bosses. The other 60 can't be checked. |
| `wiki_item` | 60 | No. `item-digests.json` has item ids and digests, no names. | Can't be checked. |
| `wiki_quest` | 60 | No. `client-quest-starts.json` has quest and NPC ids. `client-quest-lines.json` names 3 quest lines. | Can't be checked. |

Some of these samples may not be in Forever, but the files cannot prove it either way. Dropping them by guess would make the in-game bank smaller
without showing they are out of scope. To check these kinds, we'd need item, NPC and quest names from the client.
Those are a new data source and need a ledger entry before anyone uses them. This change does not add one.

## Reproduce

```sh
cd kb
npm run kb -- question-bank --db <release> --spanish --out current.jsonl
npm run kb -- question-bank --db <release> --spanish --in-game --out in-game.jsonl
npm run kb -- question-eval current.jsonl --db <release> --limit 8 --out current.md --json current.json
npm run kb -- question-eval in-game.jsonl --db <release> --limit 8 --out in-game.md --json in-game.json
```

Run with `EVERLOOT_PUBLIC_CORPUS_URL` and `EVERLOOT_UPLOADS` unset, so no player data joins. Each bank command
gave byte-identical output on two runs. The current bank is byte-identical to the bilingual bank used for
`question-gaps-2026-12-17.md`.
