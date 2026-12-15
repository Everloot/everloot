# Answerability rerun, 2026-12-15 (issue #1996)

This report re-runs the 2026-11-10 answerability evaluation
(`question-eval-2026-11-10-answerability.md`) on today's main (b6e9e787e). Machine-readable totals,
bank hashes and per-run result hashes are in `question-eval-2026-12-15-answerability.json`, next to
this file.

## Settings (identical for every run)

- Observations are disconnected: neither `EVERLOOT_PUBLIC_CORPUS_URL` nor `EVERLOOT_UPLOADS` is set.
- `dataAsOf` is null, `--limit 8`, with no model, no network and no environment file.
- The scorer is unchanged since 2026-11-10. The only edit to `kb/src/question-eval.ts` is the
  `\u` escape form of the quote characters (#1602), which does not change the scoring.
- The control and Run A use the 11-10 game files (build 1.60.1.70862, taken from commit 2c88dcae6).
  Runs B and C use the game files committed on main (build 1.60.1.71346).

| Run | Bank | Release | Game files | Code |
|---|---|---|---|---|
| Control | frozen banks | 2026-10-24 | 1.60.1.70862 | 2c88dcae6 (the 11-10 #1101 merge) |
| A | frozen banks | 2026-10-24 (the 11-10 release) | 1.60.1.70862 | main b6e9e787e |
| B | frozen banks | 2026-11-01 (the release served today) | 1.60.1.71346 | main b6e9e787e |
| C | bank generated today (`question-bank --spanish`) | 2026-11-01 | 1.60.1.71346 | main b6e9e787e |

The frozen banks were regenerated from commit 2c88dcae6. Their counts match exactly: 2,786
files-only questions (1,527 keyed) and 7,448 bilingual questions (3,054 keyed). The bank today's
code builds from the 11-10 game files is byte-identical to the frozen files-only bank. Today's banks
hold 2,792 files-only questions (1,529 keyed) and 7,460 bilingual questions (3,058 keyed).

## Results

The real-answer rate is the headline metric.

| Bank | Metric | Control (11-10 code) | Run A | Run B | Run C |
|---|---|---:|---:|---:|---:|
| Files-only (English) | Any evidence | 2,776/2,786 (99.64%) | 2,776/2,786 (99.64%) | 2,776/2,786 (99.64%) | 2,782/2,792 (99.64%) |
| Files-only (English) | Observed | 0/2,786 (0.00%) | 0/2,786 (0.00%) | 0/2,786 (0.00%) | 0/2,792 (0.00%) |
| Files-only (English) | Files | 2,556/2,786 (91.74%) | 2,555/2,786 (91.71%) | 2,547/2,786 (91.42%) | 2,561/2,792 (91.73%) |
| Files-only (English) | Lore | 2,773/2,786 (99.53%) | 2,185/2,786 (78.43%) | 2,186/2,786 (78.46%) | 2,190/2,792 (78.44%) |
| Files-only (English) | **Real answer** | **2,051/2,786 (73.62%)** | **2,051/2,786 (73.62%)** | **2,046/2,786 (73.44%)** | **2,053/2,792 (73.53%)** |
| Files-only (English) | All key facts in answering claims | 1,468/1,527 (96.14%) | 1,468/1,527 (96.14%) | 1,463/1,527 (95.81%) | 1,470/1,529 (96.14%) |
| Bilingual, English | Any evidence | 3,736/3,746 (99.73%) | 3,736/3,746 (99.73%) | 3,736/3,746 (99.73%) | 3,742/3,752 (99.73%) |
| Bilingual, English | Observed | 0/3,746 (0.00%) | 0/3,746 (0.00%) | 0/3,746 (0.00%) | 0/3,752 (0.00%) |
| Bilingual, English | Files | 2,626/3,746 (70.10%) | 2,625/3,746 (70.07%) | 2,617/3,746 (69.86%) | 2,631/3,752 (70.12%) |
| Bilingual, English | Lore | 3,733/3,746 (99.65%) | 3,138/3,746 (83.77%) | 3,139/3,746 (83.80%) | 3,143/3,752 (83.77%) |
| Bilingual, English | **Real answer** | **2,157/3,746 (57.58%)** | **2,157/3,746 (57.58%)** | **2,152/3,746 (57.45%)** | **2,159/3,752 (57.54%)** |
| Bilingual, English | All key facts in answering claims | 1,468/1,527 (96.14%) | 1,468/1,527 (96.14%) | 1,463/1,527 (95.81%) | 1,470/1,529 (96.14%) |
| Bilingual, Spanish | Any evidence | 3,701/3,702 (99.97%) | 3,692/3,702 (99.73%) | 3,692/3,702 (99.73%) | 3,698/3,708 (99.73%) |
| Bilingual, Spanish | Observed | 0/3,702 (0.00%) | 0/3,702 (0.00%) | 0/3,702 (0.00%) | 0/3,708 (0.00%) |
| Bilingual, Spanish | Files | 2,605/3,702 (70.37%) | 2,605/3,702 (70.37%) | 2,597/3,702 (70.15%) | 2,611/3,708 (70.42%) |
| Bilingual, Spanish | Lore | 3,699/3,702 (99.92%) | 3,059/3,702 (82.63%) | 3,061/3,702 (82.69%) | 3,065/3,708 (82.66%) |
| Bilingual, Spanish | **Real answer** | **2,141/3,702 (57.83%)** | **2,141/3,702 (57.83%)** | **2,136/3,702 (57.70%)** | **2,143/3,708 (57.79%)** |
| Bilingual, Spanish | All key facts in answering claims | 1,468/1,527 (96.14%) | 1,468/1,527 (96.14%) | 1,463/1,527 (95.81%) | 1,470/1,529 (96.14%) |
| Bilingual, combined | Any evidence | 7,437/7,448 (99.85%) | 7,428/7,448 (99.73%) | 7,428/7,448 (99.73%) | 7,440/7,460 (99.73%) |
| Bilingual, combined | Observed | 0/7,448 (0.00%) | 0/7,448 (0.00%) | 0/7,448 (0.00%) | 0/7,460 (0.00%) |
| Bilingual, combined | Files | 5,231/7,448 (70.23%) | 5,230/7,448 (70.22%) | 5,214/7,448 (70.01%) | 5,242/7,460 (70.27%) |
| Bilingual, combined | Lore | 7,432/7,448 (99.79%) | 6,197/7,448 (83.20%) | 6,200/7,448 (83.24%) | 6,208/7,460 (83.22%) |
| Bilingual, combined | **Real answer** | **4,298/7,448 (57.71%)** | **4,298/7,448 (57.71%)** | **4,288/7,448 (57.57%)** | **4,302/7,460 (57.67%)** |
| Bilingual, combined | All key facts in answering claims | 2,936/3,054 (96.14%) | 2,936/3,054 (96.14%) | 2,926/3,054 (95.81%) | 2,940/3,058 (96.14%) |

The control matches every row of the 11-10 report. **Run A reproduces the 11-10 real-answer figures
exactly: 73.62% files-only and 57.71% bilingual.** A per-question comparison of the control and
Run A finds 0 real-answer flips.

**Rerun check (AC-4):** every run (A, B and C, both banks) was run twice with the same commands.
The `results` arrays, totals and per-template rows are identical; only the `ranAt` timestamp
differs. The JSON baseline records the sha256 of each `results` array.

### Per-question rows

The JSON baseline holds one row per question for every run, under `questions.tables`. The tables
are the frozen files-only and frozen bilingual banks (control, A and B), and today's two banks (C).
A row is the question id followed by one cell per run:

- resolution
- evidence kinds
- evidence count
- real answer (0/1)
- page (0/1)
- the number of missing key facts

The rows hold no question text, no evidence text and no fact strings. They were screened against
the same lists as the data-policy check:

- **Achievement text.** Missing-fact strings are left out, because some are zone names that are
  also the text of an exploration criterion.
- **Held-back zones.** The only ids that name a held-back zone are the what-is, how-get and
  criteria questions for the three achievement titles already shown below (`explore-riverglades`,
  `explore-mount-hyjal`, `explore-shen-dralas`), plus their Spanish copies.

To see which questions changed between two runs, compare their cells for the same id.

### Run A against the control: other differences

Real answers are unchanged. Every other difference comes from one of these merged changes:

- **Lore falls from 2,773 to 2,185 (files-only) and from 7,432 to 6,197 (bilingual).** 587 and
  1,225 questions now get the files' facts without the archive lore beside them. Cause: #1634
  stops adding archive lore once a files or observed fact answers the predicate the question asks.
- **Files falls by 1 (2,556 to 2,555).** The alias "ony attunement" now gets the curated Onyxia
  raid guide instead of the files' facts plus lore. Causes: #1857 (Onyxia raid guide answers) and
  #1941 (sourced next steps in direct answers).
- **Spanish "any evidence" falls by 9 (3,701 to 3,692).** These are 9 Spanish "where is" questions
  for boss names the bank cannot resolve: Testwerk, Zilbagob, Pyranis, Solistrasza, Caldoran,
  Unk'omon, Shadetooth, Witherfang and Deathulus. They no longer pull in lore that never answered
  them, and none of them had a real answer before. Causes: the search changes in #1233 (nearby
  title spellings) and #1292 (keep common words, translate before respelling).
- Small changes in the lore and page counts of the Maryla questions come from the same #1233 and
  #1292 search changes.

### Run B against Run A

- Run B changes both the release (2026-10-24 to 2026-11-01) and the game files.
- It loses 10 real answers: 5 English and 5 Spanish. All 10 are questions about talents that the
  current game files no longer contain: Improved Serpent Sting, Improved Wrath, Improved Moonfire
  and Moonfury.
- The files-to-lore shifts are also small: 13 English and 3 Spanish rows.
- Nothing in today's data or code lowers the rate on questions the game still supports.

### Run C against Run B (the bridge table)

Run B and Run C share the code, release, game files and settings. Only the bank differs.

| Bank | Frozen bank (Run B) | Refreshed bank (Run C) |
|---|---:|---:|
| Files-only real answer | 2,046/2,786 (73.44%) | 2,053/2,792 (73.53%) |
| Bilingual English real answer | 2,152/3,746 (57.45%) | 2,159/3,752 (57.54%) |
| Bilingual Spanish real answer | 2,136/3,702 (57.70%) | 2,143/3,708 (57.79%) |
| Bilingual combined real answer | 4,288/7,448 (57.57%) | 4,302/7,460 (57.67%) |
| Key facts, files-only | 1,463/1,527 (95.81%) | 1,470/1,529 (96.14%) |

## What changed since 2026-11-10

### Releases and game builds

- **Release.** The 11-10 report used the 2026-10-24 public release. The site has served the
  2026-11-01 release since #658. Both hold the same two sources: the 2023 Warcraft Wiki archive
  (260,599 records, CC BY-SA) and one curated record.
- **Game build.** It moved from 1.60.1.70862 to 1.60.1.71346. The game-data PRs in between were
  #1102 (70888), #1174 (70938), #1311 (70959, restamped by #1333), #1434 (71037), #1497 (71091),
  #1511 (71139), #1798 (71309) and #1853 (71346).

### Question diff (`question-diff`, frozen files-only bank against today's)

4 changed, 10 added, 8 removed.

| Change | Questions |
|---|---|
| Changed (4) | Boss lists: Blackrock Spire adds Mor Grayhoof, Blackrock Depths adds Theldren, Stratholme adds Jarien and Sothos, Dire Maul adds Isalien |
| Added (10) | Where is Mor Grayhoof, Theldren, Jarien and Sothos, Isalien. What is, and which class has, Starlight Wrath, Moon and Stars, Dreamstate (Druid, Balance) |
| Removed (8) | What is, and which class has, Improved Wrath, Improved Moonfire, Moonfury (Druid) and Improved Serpent Sting (Hunter) |

`question-diff` lists keyed answers only. By question id, the files-only bank adds 14 questions and
removes 8 (2,786 to 2,792). The 4 extra questions are "what drops from" questions for the four new
bosses, which have no keyed answer. The bilingual bank has the same 14 additions and 8 removals in
English and again in Spanish (7,448 to 7,460).

### New data and pages

The eval reads only `map.json`, `client-encounters.json`, `client-mounts.json`,
`client-achievements.json`, `client-layer.json` and the talent files. The new game-data files below
feed pages and tools. They do not enter this eval.

| File | PR |
|---|---|
| build-version.json | #1193 |
| client-recipe-items | #1239 |
| client-terrain | #1297 |
| client-disenchant | #1318 |
| client-item-sets | #1505 |
| client-collections | #1506 |
| client-holidays, pet families | #1507 |
| client-places | #1508 |
| item-digests | #1551 |
| client-spells | #1552 |
| item-categories | #1567 |
| item-facets | #1569 |
| client-quest-starts | #1586 |
| client-profession-guide | #1692 |
| profession-leveling | #1707 |
| client-crates | #1915 |
| spell-digests | #1917 |

The retrieval and answer-path changes since 11-10 are #1124, #1170, #1233, #1292, #1634, #1784,
#1857 and #1941. The new guide answers are the Onyxia raid guide (#1857) and sourced next steps
(#1941).

### Protocol version

The protocol was 2.1.0 on 11-10. It is 2.7.0 now.

| Version | PR |
|---|---|
| 2.2.0 | #1166 |
| 2.3.0 | #1191 |
| 2.4.0 | #1361 |
| 2.5.0 | #1403 |
| 2.6.0 | #1842 |
| 2.7.0 | #1971 |

`packages/protocol/CHANGELOG.md` lists the details.

## Data-policy check (AC-5)

Two read-only audits re-ran every question through the same `answerSources` call the eval uses, at
limit 8, and checked every evidence piece in all six runs. Pieces checked: 8,728 (A files-only),
22,497 (A bilingual), 8,728 (B files-only), 22,505 (B bilingual), 8,738 (C files-only) and 22,518
(C bilingual). Each claim is one of three kinds: files, lore or curated.

**Source (all kinds).**
- Every piece cites everloot.app, or the 2023 Warcraft Wiki archive as lore under CC-BY-SA-4.0.
- Only the curated pieces cite news.blizzard.com.
- No live warcraft.wiki.gg evidence, wowdb.com or Fandom piece appears.
- Both release manifests list only the 2023 archive and the curated record, and that archive
  predates the ai-train signal.
- **0 pieces come from an ai-train=no source.**

**Limit.** **0 results have more than 8 pieces.**

**Achievement descriptions and criteria: what is checked, and how far the claim goes.**
- **Files claims, by provenance.** Every files claim must equal one of the fact claims
  `kb/src/files-evidence.ts` builds from names, ids and counts, or the level-list sentence. Those
  builders never read the description or criteria fields; achievement claims say only "the
  criteria text is on its page". **0 files claims in any run fall outside these templates.** So
  no files claim carries description or criteria text, at any length.
- **Long text, all kinds.** In the first audit, the 152 description and criteria texts of 6 or more
  words had **0 hits** in claims of any kind.
- **Short text.** The second audit matched every non-title description and criteria text, at any
  length, against claims of every kind, as whole words. That is 1,579 texts in the 11-10 files and
  1,577 now; 1,427 and 1,425 of them are under 6 words. Hits were split in two:
  - texts that are themselves a known game name (zone, continent, instance, boss, flight point,
    mount or achievement title);
  - all other text.

  There are hits, as expected: short criteria are mostly place and creature names, such as
  "Westfall", "Undead" or "Blackrock Mountain", and the same words appear in names and in the
  archive.
  - In files claims these hits are names inside template sentences, as the provenance check shows.
  - In lore claims they are the 2023 archive's own wording, which mentions the same places. That
    is not text taken from the game files.

  **What the zero claim covers:** no piece copies achievement description or criteria text out of
  the game files. It does not say that a short criterion word, such as a zone name, never appears
  in evidence. It does.

**Held-back zones (all kinds, claims and URLs).** The second audit matched the 7 held-back zone
names, and the flight points in them, as whole words or URL slugs, against claims and URLs of every
kind.
- **Files claims: 9 pieces per files-only run and 18 per bilingual run.** All are the achievement
  titles "Explore Riverglades", "Explore Mount Hyjal" and "Explore Shen'dralas", for example
  "Explore Riverglades: an achievement, 0 points, 12 criteria; the criteria text is on its page".
  They give no facts about the zones.
- **Lore claims: 22 pieces per files-only run and 79 per bilingual run.** These are 2023 archive
  sentences that mention one held-back zone by name. They are archive lore, which cannot establish
  current Forever gameplay, and they come from questions about other subjects. The sentences are
  not quoted here until the decision below is made.
- **Curated claims:** 0.

`docs/DATA_POLICY.md` has no rule on achievement titles, or archive mentions, that name a held-back
zone.

**Open for a decision, not fixed here:** this is left for Carlos to decide. Fixes are out of scope
for #1996, so AC-5 is not claimed as fully met.

## Bank-refresh verdict

**Keep the frozen banks as the regression baseline and add the refreshed bank beside them.**

- The frozen banks still reproduce 11-10 exactly, so they remain the only like-for-like link to
  earlier reports.
- The question diff is small (4 changed, 10 added, 8 removed). On the same code, release and files,
  the two banks differ by at most 0.10 points on every real-answer row (bridge table above).
- Replacing the frozen banks would cut comparability with every earlier report and gain little.
- The 8 removed talent questions explain all of Run B's 10 lost real answers. Future reports should
  show both banks until a later refresh changes them materially.

## Reproducing this report

Everything runs offline: no model, no network and no environment file. Placeholders are in
capitals. Run the blocks below in this order, in one bash shell: setup, preflight, banks and
control, then runs A, B and C. The setup records the working folder as `ROOT`. Every later block
uses quoted absolute paths from it, runs in its own subshell with `set -e`, and stops at the first
failed command, so it works from any directory and with paths that contain spaces.

### Inputs

| Input | Where it comes from | sha256 or git id |
|---|---|---|
| 2026-10-24 release (`2026-10-24-everloot-public.sqlite`) | the project's approved release store, the same one `web/scripts/fetch-release.mjs` reads; the sha256 matches its `.manifest.json` | `1da67976a3a28f39db8bded69d6eb210d97cc56cc2ba1242dcb75283a061b6c7` |
| 2026-11-01 release (`2026-11-01-everloot-public.sqlite`) | same store; the sha256 matches its `.manifest.json` | `6bcd27976d32ce83ccd392e3753d41e2951fcd1004c6a67b3014777eb3861a38` |
| 11-10 game files (build 1.60.1.70862) | `web/src/data/game-data` at commit 2c88dcae6 | git tree `225aef2e063cf0eec96615a740e53b38e57d8e60` |
| Current game files (build 1.60.1.71346) | `web/src/data/game-data` at commit b6e9e787e | git tree `46d6208b61207f19b93027267f28c58378cf047a` |
| Frozen files-only bank (2,786) | built below at 2c88dcae6 | `2bc732497ccd1a67201e5481accfcc5bc321bc4319e7e74d2d380f15f1a9e09c` |
| Frozen bilingual bank (7,448) | built below at 2c88dcae6 | `f565ae69696d5059f7ad289f77268171905584031417e8396ac5eaa4a9ced9e9` |
| Today's files-only bank (2,792) | built below at b6e9e787e | `25c4cda2fb61ee52233fccd25e0a5c8eba0a2a82cdb9e5ce531f0a2a58f73ec7` |
| Today's bilingual bank (7,460) | built below at b6e9e787e | `eed26d5f5efc0f3307b408345c56e98acd7e7a30e49b4a13abf02b021dbb925e` |

The releases are not in git (`kb/data/` is ignored). A reader without access to the release store
cannot run the evals, but can still check a release they receive against the hashes above. The banks
are rebuilt from the commits, so their hashes can be checked by anyone with the 2026-10-24 release.

### Setup: two checkouts and the 11-10 game files

```sh
ROOT="$PWD"                             # the working folder; everything below lives in it
REPO="PATH/TO/EVERLOOT"
R1024="$(realpath "PATH/TO/2026-10-24-everloot-public.sqlite")"   # absolute, so it holds after any cd
R1101="$(realpath "PATH/TO/2026-11-01-everloot-public.sqlite")"
GD1110="$ROOT/GD1110/web/src/data/game-data"
export ROOT GD1110 R1024 R1101
( set -e
  git -C "$REPO" fetch origin
  git -C "$REPO" worktree add "$ROOT/OLD" 2c88dcae6      # the 11-10 code (#1101 merge)
  git -C "$REPO" worktree add "$ROOT/NEW" b6e9e787e      # today's main
  for d in "$ROOT/OLD" "$ROOT/NEW"; do
    (cd "$d/packages/protocol" && npm ci && npm run build)
    (cd "$d/kb" && npm ci)
    (cd "$d/web" && npm ci --ignore-scripts)             # kb imports web code
  done
  mkdir "$ROOT/GD1110"
  git -C "$ROOT/NEW" archive 2c88dcae6 web/src/data/game-data | tar -x -C "$ROOT/GD1110"
  git -C "$ROOT/NEW" rev-parse 2c88dcae6:web/src/data/game-data   # expect 225aef2e…
  sha256sum "$R1024" "$R1101"                            # expect 1da67976… and 6bcd2797…
)
```

### Preflight: no environment file, no corpus

`kb` loads `kb/.env` when the file exists, and it joins observations only when
`EVERLOOT_PUBLIC_CORPUS_URL` or `EVERLOOT_UPLOADS` is set. Run this in each shell before the evals.

```sh
unset EVERLOOT_PUBLIC_CORPUS_URL EVERLOOT_UPLOADS
for d in "$ROOT/OLD" "$ROOT/NEW"; do test ! -e "$d/kb/.env" || { echo "remove $d/kb/.env first"; exit 1; }; done
env | grep -E '^EVERLOOT_(PUBLIC_CORPUS_URL|UPLOADS)=' && exit 1
```

Every eval JSON must then show `"corpusConnected": false` and `"dataAsOf": null`.

### Banks and control (11-10 code)

```sh
( set -e; cd "$ROOT/OLD/kb"
npm run kb -- question-bank --files-only --out files-only.jsonl
npm run kb -- question-bank --db "$R1024" --spanish --out bilingual.jsonl
sha256sum files-only.jsonl bilingual.jsonl               # expect 2bc73249… and f565ae69…
npm run kb -- question-eval files-only.jsonl --db "$R1024" --limit 8 --out ctl-files.md --json ctl-files.json
npm run kb -- question-eval bilingual.jsonl  --db "$R1024" --limit 8 --out ctl-bi.md   --json ctl-bi.json
)
```

The control uses the game files committed at 2c88dcae6, the default `--game-data`.

### Runs A, B and C (today's code)

```sh
( set -e; cd "$ROOT/NEW/kb"
# The frozen banks from the previous block; the block stops here if they are missing.
cp "$ROOT/OLD/kb/files-only.jsonl" "$ROOT/OLD/kb/bilingual.jsonl" .
# Run A: 11-10 release, 11-10 game files
npm run kb -- question-eval files-only.jsonl --db "$R1024" --game-data "$GD1110" --limit 8 --out A-files.md --json A-files.json
npm run kb -- question-eval bilingual.jsonl  --db "$R1024" --game-data "$GD1110" --limit 8 --out A-bi.md   --json A-bi.json

# Run B: today's release, committed game files (the default --game-data)
npm run kb -- question-eval files-only.jsonl --db "$R1101" --limit 8 --out B-files.md --json B-files.json
npm run kb -- question-eval bilingual.jsonl  --db "$R1101" --limit 8 --out B-bi.md   --json B-bi.json

# Run C: banks generated today, same options
npm run kb -- question-bank --files-only --out today-files-only.jsonl
npm run kb -- question-bank --db "$R1101" --spanish --out today-bilingual.jsonl
sha256sum today-files-only.jsonl today-bilingual.jsonl   # expect 25c4cda2… and eed26d5f…
npm run kb -- question-eval today-files-only.jsonl --db "$R1101" --limit 8 --out C-files.md --json C-files.json
npm run kb -- question-eval today-bilingual.jsonl  --db "$R1101" --limit 8 --out C-bi.md   --json C-bi.json

# Question diff between builds. The before bank is built from the 11-10 files with today's code;
# it is byte-identical to files-only.jsonl.
npm run kb -- question-bank --files-only --game-data "$GD1110" --out before-files-only.jsonl
npm run kb -- question-diff before-files-only.jsonl today-files-only.jsonl --out question-diff.md
)
```

For the rerun check, run the six evals again into new files and compare them: everything but
`ranAt` must match.

### Checking a regenerated run against the committed rows

For each run, the JSON baseline holds `resultsSha256`, the sha256 of `JSON.stringify(results)` from
that run's `--json` output. `questions.tables[].rowsSha256` hashes the committed per-question rows.
A regenerated run matches when this prints the committed `resultsSha256`:

```sh
node -e 'const r=require(process.argv[1]).results;console.log(require("crypto").createHash("sha256").update(JSON.stringify(r)).digest("hex"))' "$ROOT/NEW/kb/A-files.json"
```

## Tests

- `npm test` in `kb` passes: 229 files, with 2,659 tests passed and 1 skipped.
- `npm run kb -- test`, as written in the issue, is not a KB CLI command. It prints the usage text
  and exits with code 1. The vitest suite above is the KB test.
