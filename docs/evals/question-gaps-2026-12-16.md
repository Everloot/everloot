# Question gaps, 2026-12-16

This report answers #1997 from the #1996 baseline. It reads one committed eval and assigns every
miss exactly one cause; it does not call a model, use the network, or read an environment file.
Baseline: `docs/evals/question-eval-2026-12-15-answerability.json` (sha256 `71e849db2cc18c21cd60d42e96f943e010e5c799546132d766ad27554432eded`).

**Headline.** The files-only bank answers 2,053 of 2,792 questions (73.53%). The bilingual bank
answers 4,302 of 7,460 (57.67%). That 15.9-point gap is not a Spanish gap: of 3,692 paired
questions, **0** answer in one language and miss in the other. The bilingual bank's wiki sample is
mostly outside the game: 53 of 60 `wiki_instance` ids and 57 of 60 `wiki_zone` ids do not match the
committed files, and those subjects account for 311 of 315 misses in those shapes. Only 34 of 360
instance/zone questions are in scope, and 30 of those 34 answer. The real files-only gaps are drops
(316), criteria (149, policy), boss locations (76), flight (59), zone levels (46), topics (34),
professions (24), categories (17), aliases (9), mounts (6) and instance levels (3).

## What changed from the frozen bank

The refreshed bank (C) is not worse than the frozen bank (B).

| Run | Bank | Questions | Answered | Rate | Missed |
| --- | --- | --- | --- | --- | --- |
| B | frozen files | 2786 | 2046 | 73.44% | 740 |
| C | today files | 2792 | 2053 | 73.53% | 739 |
| B | frozen bilingual | 7448 | 4288 | 57.57% | 3160 |
| C | today bilingual | 7460 | 4302 | 57.67% | 3158 |

C grew by 6 files-only questions and 12 bilingual questions, and answered 7 more files-only and 14 more bilingual. Five talent questions per language were removed in C; the missing-key cause falls from 64 to 59. The refresh is safe to adopt, with the bank-scope caveat below.

## How a miss is counted

Each cell keeps resolution, evidence kinds, evidence count, real answer, page and missing-fact
count. The id is `<template>:<kind>:<slug>`, Spanish prefixed `es:`. One cause per miss, first match:

1. **P** held by data policy: `criteria:achievement`.
2. **K** claim present but a keyed fact missing: `missingFacts > 0`.
3. **U** name not resolved: resolution `u`.
4. **S** unsupported question shape: `topic` and `category-best`.
5. **N** no evidence: no evidence kinds.
6. **D** data we don't have: the shape's answer data is absent (zone levels, mount field, entrance, encounter-map names, profession facts).
7. **C** evidence without a claim bearing the asked predicate: the default for a resolved miss.

**A** (only an unavailable notice) is 0: the eval filters `not available from permitted facts` notices
before the cells are written, so the baseline cannot tell a filtered notice from no evidence. The 9
blank-evidence `where-is:boss` cells are unresolved names, so they count as U. The cause counts below
add to the misses on every row.

| Run | Lang | Questions | Answered | Missed | Rate | U | C | D | P | S | K | N | A | Sum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B files | en | 2786 | 2046 | 740 | 73.44% | 131 | 253 | 104 | 149 | 39 | 64 | 0 | 0 | 740 |
| B bilingual | en | 3746 | 2152 | 1594 | 57.45% | 131 | 1047 | 164 | 149 | 39 | 64 | 0 | 0 | 1594 |
| B bilingual | es | 3702 | 2136 | 1566 | 57.70% | 131 | 1038 | 164 | 149 | 20 | 64 | 0 | 0 | 1566 |
| C files | en | 2792 | 2053 | 739 | 73.53% | 131 | 257 | 104 | 149 | 39 | 59 | 0 | 0 | 739 |
| C bilingual | en | 3752 | 2159 | 1593 | 57.54% | 131 | 1051 | 164 | 149 | 39 | 59 | 0 | 0 | 1593 |
| C bilingual | es | 3708 | 2143 | 1565 | 57.79% | 131 | 1042 | 164 | 149 | 20 | 59 | 0 | 0 | 1565 |

Cause counts are shape-level. A resolved miss in a wiki shape is C because the lore page does not
carry a structured claim, not because the page is empty. A shape with a mixed split (boss drops,
boss locations, mounts, instance levels) shows both causes in the shape tables.

## Files-only bank (English)

The in-scope bank: every subject is a game-data subject. This is the fair player-facing baseline.

| Shape | Questions | Misses | Cause split | Likely fix | Upper bound |
| --- | --- | --- | --- | --- | --- |
| `drops:boss` | 316 | 316 | 68 U + 248 C | `drop-data` | 316 |
| `criteria:achievement` | 149 | 149 | 149 P | `policy-decision` | 149 |
| `where-is:boss` | 316 | 76 | 48 U + 28 D | `encounter-map-names` | 76 |
| `flight-to:flight` | 59 | 59 | 59 K | `flight-routing` | 59 |
| `level:zone` | 46 | 46 | 46 D | `zone-level` | 46 |
| `topic:topic` | 40 | 34 | 34 S | `curated-answer` | 34 |
| `category-best:item_category` | 17 | 17 | 12 U + 5 S | `define-best` | 17 |
| `profession-level:profession` | 12 | 12 | 12 D | `profession-facts` | 12 |
| `profession-makes:profession` | 12 | 12 | 12 D | `profession-facts` | 12 |
| `alias:alias` | 20 | 9 | 9 C | `alias-facts` | 9 |
| `riding-skill:mount` | 134 | 6 | 2 U + 4 D | `mount-data` | 6 |
| `level:instance` | 25 | 3 | 1 U + 2 D | `entrance-data` | 3 |

### Examples (ids, not question text)

The baseline stores no question text. These are stable bank ids; the frozen bank in #1996 holds the
text.

- `drops:boss`: `drops:boss:rahuz`, `drops:boss:rethilgore`, `drops:boss:razorclaw-the-butcher`
- `criteria:achievement`: `criteria:achievement:explore-dun-morogh`, `criteria:achievement:conqueror-of-the-lair`, `criteria:achievement:explore-durotar`
- `where-is:boss`: `where-is:boss:rahuz`, `where-is:boss:anub-rekhan`, `where-is:boss:grand-widow-faerlina`
- `flight-to:flight`: `flight-to:flight:stormwind`, `flight-to:flight:sentinel-hill`, `flight-to:flight:lakeshire`
- `level:zone`: `level:zone:durotar`, `level:zone:mulgore`, `level:zone:the-barrens`
- `topic:topic`: `topic:topic:what-is-wow-forever`, `topic:topic:when-does-forever-launch`, `topic:topic:is-forever-the-same-as-classic`

## Bilingual bank, English

| Shape | Questions | Misses | Cause split | Likely fix | Upper bound |
| --- | --- | --- | --- | --- | --- |
| `drops:boss` | 316 | 316 | 68 U + 248 C | `drop-data` | 316 |
| `criteria:achievement` | 149 | 149 | 149 P | `policy-decision` | 149 |
| `where-is:boss` | 316 | 76 | 48 U + 28 D | `encounter-map-names` | 76 |
| `drops-from:wiki_item` | 60 | 60 | 60 C | `drop-data` | 60 |
| `drops:wiki_npc` | 60 | 60 | 60 C | `drop-data` | 60 |
| `how-get:wiki_item` | 60 | 60 | 60 C | `wiki-facts` | 60 |
| `level:wiki_zone` | 60 | 60 | 60 D | `zone-level` | 60 |
| `quest-giver:wiki_quest` | 60 | 60 | 60 C | `quest-facts` | 60 |
| `quest-how:wiki_quest` | 60 | 60 | 60 C | `quest-facts` | 60 |
| `quest-reward:wiki_quest` | 60 | 60 | 60 C | `quest-facts` | 60 |
| `sells:wiki_item` | 60 | 60 | 60 C | `vendor-data` | 60 |
| `worth:wiki_item` | 60 | 60 | 60 C | `price-data` | 60 |
| `flight-to:flight` | 59 | 59 | 59 K | `flight-routing` | 59 |
| `where-is:wiki_npc` | 60 | 59 | 59 C | `wiki-facts` | 59 |
| `where-is:wiki_zone` | 60 | 54 | 54 C | `wiki-facts` | 54 |
| `level:wiki_instance` | 60 | 51 | 51 C | `wiki-facts` | 51 |
| `bosses:wiki_instance` | 60 | 50 | 50 C | `wiki-facts` | 50 |
| `entrance:wiki_instance` | 60 | 50 | 50 C | `wiki-facts` | 50 |
| `where-is:wiki_instance` | 60 | 50 | 50 C | `wiki-facts` | 50 |
| `level:zone` | 46 | 46 | 46 D | `zone-level` | 46 |
| `topic:topic` | 40 | 34 | 34 S | `curated-answer` | 34 |
| `category-best:item_category` | 17 | 17 | 12 U + 5 S | `define-best` | 17 |
| `profession-level:profession` | 12 | 12 | 12 D | `profession-facts` | 12 |
| `profession-makes:profession` | 12 | 12 | 12 D | `profession-facts` | 12 |
| `alias:alias` | 20 | 9 | 9 C | `alias-facts` | 9 |
| `riding-skill:mount` | 134 | 6 | 2 U + 4 D | `mount-data` | 6 |
| `level:instance` | 25 | 3 | 1 U + 2 D | `entrance-data` | 3 |

## Bilingual bank, Spanish

| Shape | Questions | Misses | Cause split | Likely fix | Upper bound |
| --- | --- | --- | --- | --- | --- |
| `drops:boss` | 316 | 316 | 68 U + 248 C | `drop-data` | 316 |
| `criteria:achievement` | 149 | 149 | 149 P | `policy-decision` | 149 |
| `where-is:boss` | 316 | 76 | 48 U + 28 D | `encounter-map-names` | 76 |
| `drops-from:wiki_item` | 60 | 60 | 60 C | `drop-data` | 60 |
| `drops:wiki_npc` | 60 | 60 | 60 C | `drop-data` | 60 |
| `how-get:wiki_item` | 60 | 60 | 60 C | `wiki-facts` | 60 |
| `level:wiki_zone` | 60 | 60 | 60 D | `zone-level` | 60 |
| `quest-giver:wiki_quest` | 60 | 60 | 60 C | `quest-facts` | 60 |
| `quest-how:wiki_quest` | 60 | 60 | 60 C | `quest-facts` | 60 |
| `quest-reward:wiki_quest` | 60 | 60 | 60 C | `quest-facts` | 60 |
| `sells:wiki_item` | 60 | 60 | 60 C | `vendor-data` | 60 |
| `worth:wiki_item` | 60 | 60 | 60 C | `price-data` | 60 |
| `flight-to:flight` | 59 | 59 | 59 K | `flight-routing` | 59 |
| `where-is:wiki_npc` | 60 | 59 | 59 C | `wiki-facts` | 59 |
| `where-is:wiki_zone` | 60 | 54 | 54 C | `wiki-facts` | 54 |
| `level:wiki_instance` | 60 | 51 | 51 C | `wiki-facts` | 51 |
| `bosses:wiki_instance` | 60 | 50 | 50 C | `wiki-facts` | 50 |
| `entrance:wiki_instance` | 60 | 50 | 50 C | `wiki-facts` | 50 |
| `where-is:wiki_instance` | 60 | 50 | 50 C | `wiki-facts` | 50 |
| `level:zone` | 46 | 46 | 46 D | `zone-level` | 46 |
| `category-best:item_category` | 17 | 17 | 12 U + 5 S | `define-best` | 17 |
| `topic:topic` | 16 | 15 | 15 S | `curated-answer` | 15 |
| `profession-level:profession` | 12 | 12 | 12 D | `profession-facts` | 12 |
| `profession-makes:profession` | 12 | 12 | 12 D | `profession-facts` | 12 |
| `riding-skill:mount` | 134 | 6 | 2 U + 4 D | `mount-data` | 6 |
| `level:instance` | 25 | 3 | 1 U + 2 D | `entrance-data` | 3 |

## Bilingual bank, English + Spanish

Sorted by combined misses. Paired questions move together, so every shape except `topic` and `alias` doubles.

| Shape | Questions | Misses | Cause split | Likely fix | Upper bound |
| --- | --- | --- | --- | --- | --- |
| `drops:boss` | 632 | 632 | 136 U + 496 C | `drop-data` | 632 |
| `criteria:achievement` | 298 | 298 | 298 P | `policy-decision` | 298 |
| `where-is:boss` | 632 | 152 | 96 U + 56 D | `encounter-map-names` | 152 |
| `drops-from:wiki_item` | 120 | 120 | 120 C | `drop-data` | 120 |
| `drops:wiki_npc` | 120 | 120 | 120 C | `drop-data` | 120 |
| `how-get:wiki_item` | 120 | 120 | 120 C | `wiki-facts` | 120 |
| `level:wiki_zone` | 120 | 120 | 120 D | `zone-level` | 120 |
| `quest-giver:wiki_quest` | 120 | 120 | 120 C | `quest-facts` | 120 |
| `quest-how:wiki_quest` | 120 | 120 | 120 C | `quest-facts` | 120 |
| `quest-reward:wiki_quest` | 120 | 120 | 120 C | `quest-facts` | 120 |
| `sells:wiki_item` | 120 | 120 | 120 C | `vendor-data` | 120 |
| `worth:wiki_item` | 120 | 120 | 120 C | `price-data` | 120 |
| `flight-to:flight` | 118 | 118 | 118 K | `flight-routing` | 118 |
| `where-is:wiki_npc` | 120 | 118 | 118 C | `wiki-facts` | 118 |
| `where-is:wiki_zone` | 120 | 108 | 108 C | `wiki-facts` | 108 |
| `level:wiki_instance` | 120 | 102 | 102 C | `wiki-facts` | 102 |
| `bosses:wiki_instance` | 120 | 100 | 100 C | `wiki-facts` | 100 |
| `entrance:wiki_instance` | 120 | 100 | 100 C | `wiki-facts` | 100 |
| `where-is:wiki_instance` | 120 | 100 | 100 C | `wiki-facts` | 100 |
| `level:zone` | 92 | 92 | 92 D | `zone-level` | 92 |
| `topic:topic` | 56 | 49 | 49 S | `curated-answer` | 49 |
| `category-best:item_category` | 34 | 34 | 24 U + 10 S | `define-best` | 34 |
| `profession-level:profession` | 24 | 24 | 24 D | `profession-facts` | 24 |
| `profession-makes:profession` | 24 | 24 | 24 D | `profession-facts` | 24 |
| `riding-skill:mount` | 268 | 12 | 4 U + 8 D | `mount-data` | 12 |
| `alias:alias` | 20 | 9 | 9 C | `alias-facts` | 9 |
| `level:instance` | 50 | 6 | 2 U + 4 D | `entrance-data` | 6 |

## Spanish-only section

| Run | Pairs | Both miss | EN miss / ES answer | EN answer / ES miss | EN-only (miss) | ES-only (miss) |
| --- | --- | --- | --- | --- | --- | --- |
| B | 3686 | 1551 | 0 | 0 | 60 (43) | 16 (15) |
| C | 3692 | 1550 | 0 | 0 | 60 (43) | 16 (15) |

No paired question answers in one language and misses in the other. The 15 Spanish-only misses are
all `topic` questions that have no English twin (for example `es:topic:topic:como-hago-oro-en-level-60`);
the 43 English-only misses are 34 `topic` and 9 `alias` questions with no Spanish twin. These are bank
coverage gaps, not translation failures. Spanish should not be treated as the cause of the bilingual
rate.

## Proposed fixes, ranked by misses on this bank

The count is the raw miss count on C (English + Spanish); it is an upper bound, not a promise. The
scope check cuts the wiki instance/zone rows: only 34 of 360
instance/zone questions are in scope.

| Fix | Kind | Owner/new source | Misses (C, EN+ES) | Files-only misses (EN) | Shapes | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `drop-data` — Drops: boss and item loot | data / eval scope | PM/owner (frozen release store or curated loot) | 872 | 316 | `drops:boss`<br>`drops:wiki_npc`<br>`drops-from:wiki_item` | Largest bucket. In-scope for the files bosses, but the baseline is offline (corpusConnected: false); it cannot use the observed drop layer. Connecting a frozen release store is an eval-scope decision, not a model change. |
| `wiki-facts` — Wiki subjects: structured facts | data / new extraction | PM/owner (data policy) + dev | 748 | 0 | `where-is:wiki_npc`<br>`where-is:wiki_zone`<br>`where-is:wiki_instance`<br>`entrance:wiki_instance`<br>`level:wiki_instance`<br>`bosses:wiki_instance`<br>`how-get:wiki_item` | Raw count is mostly out-of-scope subjects: only 7/60 wiki_instance and 3/60 wiki_zone ids match the game files. In-scope upper bound is ~240 combined (1 instance + 59 NPC + 60 item; NPC/item scope unchecked). |
| `quest-facts` — Quest giver, walkthrough, reward | new source | PM/owner (new source + ledger) | 360 | 0 | `quest-giver:wiki_quest`<br>`quest-how:wiki_quest`<br>`quest-reward:wiki_quest` | The in-repo client-quest-starts.json maps quest ids to NPC ids, not names, and has no rewards. A quest source is new; ledger first. |
| `policy-decision` — Achievement criteria | policy | PM/owner | 298 | 149 | `criteria:achievement` | docs/DATA_POLICY.md keeps criteria text on the achievement page. No code fix; the owner decides whether an answer may carry it. |
| `zone-level` — Zone level ranges | new data | PM/owner (new data) | 212 | 46 | `level:zone`<br>`level:wiki_zone` | 46 files zones plus 3 in-scope wiki zones have no level range. 57 of the 60 wiki-zone subjects (114 of 120 questions) are out of scope. |
| `encounter-map-names` — Boss locations: name the 16 encounter maps | data | PM/owner (unreleased maps) + dev | 152 | 76 | `where-is:boss` | 56 combined are known instance/world-boss names (28/language); 96 combined are maps with no entrance name and need a source or a policy call. |
| `price-data` — Prices: what an item is worth | data / eval scope | PM/owner | 120 | 0 | `worth:wiki_item` | Market prices are observed and the baseline is offline. Same scope decision as drops. |
| `vendor-data` — Vendors: who sells an item | data / new source | PM/owner | 120 | 0 | `sells:wiki_item` | Lore page, no vendor fact. The market layer does not answer a vendor question; needs a vendor source. |
| `flight-routing` — Flight: how do I fly to X | code | Dev | 118 | 59 | `flight-to:flight` | flightPathClaim requires a faction and the words 'flight path'. The bank asks 'how do I fly to X'. Route the destination flight master; the question names no origin, so the answer is a destination lookup, not a route. |
| `curated-answer` — Long-tail topics | content | Content/PM | 49 | 34 | `topic:topic` | 49 combined; the 15 Spanish-only misses are unpaired Spanish topics, not translation failures. |
| `profession-facts` — Professions: level and make | code + repo data | Dev | 48 | 24 | `profession-level:profession`<br>`profession-makes:profession` | profession-leveling.json and client-recipes.json are committed but not evidence kinds. The 'profession leveling' predicate regex is /(?!)/ and can never match. |
| `define-best` — Best in a category | product | PM/owner | 34 | 17 | `category-best:item_category` | 'Best' is deliberately not a predicate. Define a ranking or retire the template. |
| `mount-data` — Mount riding skill | data | Dev/data | 12 | 6 | `riding-skill:mount` | The baseline omits the ridingSkill field for these six mount names. The source snapshot records zero for their mount types. |
| `alias-facts` — Alias meaning | code + data | Dev | 9 | 9 | `alias:alias` | The alias resolves but no claim says what it means; add an alias fact or a tool answer. |
| `entrance-data` — Instance entrance level | data | Dev/data for Onyxia; approved level data needed for Ahn'Qiraj | 6 | 3 | `level:instance` | The Onyxia LFGDungeons row provides its level. Ruins of Ahn'Qiraj and Ahn'Qiraj Temple have no usable tuning row in this build. |

### Contained fixes verified offline

The five groups account for **193 baseline misses** (2.6% of the bilingual bank). A targeted replay matched the files-bank question IDs to run C and recovered **180 real answers**. The 9 alias cases gained only a shorthand meaning, not an answer to the gameplay predicate attached to the alias, so they remain misses. A separate before-and-after run used the same 5,540 English and Spanish files-bank questions, an empty release database and disconnected player observations. Answered cases rose from 4,083 to 4,263. Every change was in these five groups, and no previously answering case regressed. The baseline totals above still describe run C.

| Fix | Recovered | Baseline misses | Verification |
| --- | --- | --- | --- |
| `flight-routing` | 118 (59 EN, 59 ES) | 118 | Named flight points, map links, faction entries, and held-back zone exclusion. |
| `profession-facts` | 48 (24 EN, 24 ES) | 48 | Recipe skill-up ranks and output IDs from the files, plus Everloot gathering guidance. |
| `alias-facts` | 0 real; 9 meaning-only | 9 | The shorthand claim explains the name, but the bank asks a gameplay predicate; `evidenceAnswers` stays false, so these 9 are not counted as real answers. |
| `mount-data` | 12 (6 EN, 6 ES) | 12 | The extractor retains recorded zero on the mount type and still omits an unknown requirement. |
| `entrance-data` | 2 (1 EN, 1 ES) | 6 | Onyxia's Lair uses its level-60 tuning row. Both Ahn'Qiraj instances remain unanswered in both languages. |

The 9 alias cases that gained only a meaning claim are `how-do-i-get-to-bwl`, `aq40-attunement`, `dm-east`, `vc-level`, `rfc-level`, `ubrs-key`, `strat-live`, `ony-attunement` and `naxx-bosses`. A real fix must answer the attached predicate (entrance, level, bosses, attunement or key), not just expand the shorthand.

The known instance/world-boss names add 56 combined (28/language) if the wiki name is allowed, for 249 combined baseline misses with them. Another 96 need a source or a policy call. The drop bucket (632 in-scope combined) needs a frozen release store; criteria (298) is a policy call; zone levels (98 in-scope) need new data; wiki facts (≤240 in-scope) need a parser and a policy read; quests (360), vendors (120) and prices (120) are unscoped and need a source. None of these is a reason to fine-tune model weights.

## Bank scope: the wiki sampler is not the game

The bilingual bank samples wiki categories, not Forever. Only 34 of 360 instance/zone questions are in scope; 311 of 315
instance/zone misses are subjects the files do not name.

| Shape group | In scope (q / answered) | Out of scope (q / answered) | Out-of-scope misses | In-scope misses |
| --- | --- | --- | --- | --- |
| wiki_instance (4 shapes) | 28 / 27 | 212 / 12 | 200 | 1 |
| wiki_zone (2 shapes) | 6 / 3 | 114 / 3 | 111 | 3 |

Out-of-scope examples: 10-player-heroic-mode, 25-player-heroic-mode, 5-player-heroic-mode, aberrus-the-shadowed-crucible, alterac-valley-tactical-overview; 7th-legion-front, altar-of-shadows, anglepoint-packing-district, ashvane-encampment, beastwatch. Some are guide,
list or difficulty pages; some are retail content; some are subzones or POIs. A few (Naxxramas) are in
`client-encounters` without an entrance name, so "not in map.json" is a lower bound on the noise, not
proof the subject is absent from Forever.

Removing the out-of-scope instance/zone questions (326 English, 326 Spanish) leaves
3426 English questions at 62.58% and 3382 Spanish at
62.92%. That is the floor of the correction: the NPC, item and quest shapes are
not scope-checked. The headline 57.67% is a bank property, not a player-facing answer rate.

**Recommendation:** scope the wiki subjects to subjects present in the Forever files (or the
Classic categories) before using the bank as a training target. Filtering is a bank-quality fix, not
an answer fix: it removes questions, it does not recover answers.

## Data policy

- `criteria:achievement` (149/language) stays on the page; this is a P cause by design. No code fix.
- No `ai-train=no` source contributed to this baseline: the #1996 eval's AC-5 check found 0 such
  pieces in every run and 0 live wiki/WoWDB/Fandom links.
- Encounter names are allowed in answers under the current policy (`docs/DATA_POLICY.md`, game-file
  facts in answers), so the boss-location misses are missing instance names, not a policy line.
- This report adds no source and uses no new data. A fix that needs a new source (quests, vendors,
  zone levels, wiki structured facts) must add the ledger entry first.

## Limits

- The baseline is offline (`corpusConnected: false`), no model, no network, no environment file.
  The observed layers (drops, prices, vendor sightings) cannot answer it.
- No question text is stored; examples are ids.
- Notices are filtered before the cells, so "only an unavailable notice" cannot be counted; it is 0
  by construction, not by proof.
- Causes are shape-level; a cell does not keep the predicate or the claim. A resolved wiki miss is C
  even when the page is rich but unstructured.
- The upper bounds count every miss in a shape. The scope check and targeted replay narrow those counts.
- The bank is a sample. It is not a log of what players asked.

## Reproduction

```sh
node kb/scripts/question-gaps.mjs \
  --baseline docs/evals/question-eval-2026-12-15-answerability.json \
  --out docs/evals/question-gaps-2026-12-16.md \
  --date 2026-12-16
```
