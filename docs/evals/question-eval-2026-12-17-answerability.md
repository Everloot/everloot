# Answerability rerun, 2026-12-17 (issue #2029)

This report re-runs the 2026-12-15 answerability evaluation
(`question-eval-2026-12-15-answerability.md`) on main after #2018 (02746a5b6). It is the "before"
for the #1995 fixes. Machine-readable totals, bank hashes and per-run result hashes are in
`question-eval-2026-12-17-answerability.json`, next to this file. The gap report regenerated from it
is `question-gaps-2026-12-17.md`.

## Settings (identical for every run)

- Observations are disconnected: neither `EVERLOOT_PUBLIC_CORPUS_URL` nor `EVERLOOT_UPLOADS` is set.
  Every eval JSON shows `"corpusConnected": false` and `"dataAsOf": null`.
- `--limit 8`, with no model, no network and no environment file.
- The scorer is unchanged since 2026-12-15.
- Runs B and C use the 2026-11-01 release and the game files committed on main (build 1.60.1.71346).

| Run | Bank | Release | Game files | Code |
|---|---|---|---|---|
| B | frozen banks (the 11-10 banks) | 2026-11-01 | 1.60.1.71346 | main 02746a5b6 |
| C | banks generated today (`question-bank --spanish`) | 2026-11-01 | 1.60.1.71346 | main 02746a5b6 |

The control and Run A of 12-15 used the 11-10 release and game files. Neither touches the code
#2018 changed, so they are not re-run here.

## Results: Run C, 12-15 against 12-17

The real-answer rate is the headline metric.

| Bank | Metric | 12-15 Run C | 12-17 Run C | Change |
|---|---|---:|---:|---:|
| Files-only (English) | Any evidence | 2,782/2,792 (99.64%) | 2,782/2,792 (99.64%) | +0 |
| Files-only (English) | Files | 2,561/2,792 (91.73%) | 2,581/2,792 (92.44%) | +20 |
| Files-only (English) | Lore | 2,190/2,792 (78.44%) | 2,105/2,792 (75.39%) | -85 |
| Files-only (English) | **Real answer** | **2,053/2,792 (73.53%)** | **2,143/2,792 (76.76%)** | **+90** |
| Files-only (English) | All key facts in answering claims | 1,470/1,529 (96.14%) | 1,536/1,536 (100.00%) | +66 |
| Bilingual, English | Any evidence | 3,742/3,752 (99.73%) | 3,742/3,752 (99.73%) | +0 |
| Bilingual, English | Files | 2,631/3,752 (70.12%) | 2,651/3,752 (70.66%) | +20 |
| Bilingual, English | Lore | 3,143/3,752 (83.77%) | 3,058/3,752 (81.50%) | -85 |
| Bilingual, English | **Real answer** | **2,159/3,752 (57.54%)** | **2,249/3,752 (59.94%)** | **+90** |
| Bilingual, English | All key facts in answering claims | 1,470/1,529 (96.14%) | 1,536/1,536 (100.00%) | +66 |
| Bilingual, Spanish | Any evidence | 3,698/3,708 (99.73%) | 3,698/3,708 (99.73%) | +0 |
| Bilingual, Spanish | Files | 2,611/3,708 (70.42%) | 2,631/3,708 (70.95%) | +20 |
| Bilingual, Spanish | Lore | 3,065/3,708 (82.66%) | 2,980/3,708 (80.37%) | -85 |
| Bilingual, Spanish | **Real answer** | **2,143/3,708 (57.79%)** | **2,233/3,708 (60.22%)** | **+90** |
| Bilingual, Spanish | All key facts in answering claims | 1,470/1,529 (96.14%) | 1,536/1,536 (100.00%) | +66 |
| Bilingual, combined | Any evidence | 7,440/7,460 (99.73%) | 7,440/7,460 (99.73%) | +0 |
| Bilingual, combined | Files | 5,242/7,460 (70.27%) | 5,282/7,460 (70.80%) | +40 |
| Bilingual, combined | Lore | 6,208/7,460 (83.22%) | 6,038/7,460 (80.94%) | -170 |
| Bilingual, combined | **Real answer** | **4,302/7,460 (57.67%)** | **4,482/7,460 (60.08%)** | **+180** |
| Bilingual, combined | All key facts in answering claims | 2,940/3,058 (96.14%) | 3,072/3,072 (100.00%) | +132 |

Observed evidence is 0 in every run, as on 12-15.

### Run B (frozen banks), real answers

The frozen banks are byte-identical to 12-15, so Run B isolates the code and data change.

| Bank | 12-15 Run B | 12-17 Run B | Change |
|---|---:|---:|---:|
| Files-only (English) | 2,046/2,786 (73.44%) | 2,136/2,786 (76.67%) | +90 |
| Bilingual, English | 2,152/3,746 (57.45%) | 2,242/3,746 (59.85%) | +90 |
| Bilingual, Spanish | 2,136/3,702 (57.70%) | 2,226/3,702 (60.13%) | +90 |
| Bilingual, combined | 4,288/7,448 (57.57%) | 4,468/7,448 (59.99%) | +180 |
| Key facts, files-only | 1,463/1,527 (95.81%) | 1,522/1,527 (99.67%) | +59 |

The 5 key-fact misses left in Run B are the 12-15 talent questions that the current game files no
longer contain (Improved Serpent Sting, Improved Wrath, Improved Moonfire, Moonfury). The refreshed
bank drops them, so Run C has none.

**Rerun check:** every run (B and C, both banks) was run twice with the same commands. Everything
but `ranAt` is identical. The JSON records `rerunIdentical: true` and the sha256 of each `results`
array.

## Per-shape delta (#2018's claim)

Run C files-only, 12-15 against 12-17. Only shapes that moved are listed; every other shape has the
same real-answer count, with no question added or removed.

| Shape | Before | After | Change | Up | Down |
|---|---:|---:|---:|---:|---:|
| `flight-to:flight` | 0/59 | 59/59 | +59 | 59 | 0 |
| `profession-level:profession` | 0/12 | 12/12 | +12 | 12 | 0 |
| `profession-makes:profession` | 0/12 | 12/12 | +12 | 12 | 0 |
| `riding-skill:mount` | 128/134 | 134/134 | +6 | 6 | 0 |
| `level:instance` | 22/25 | 23/25 | +1 | 1 | 0 |
| **Total** | 2,053 | 2,143 | **+90** | 90 | **0** |

#2018 claimed flight 59, profession 24, mount 6 and instance level 1. **All four match exactly.**

- The bilingual English and Spanish halves move by the same shapes and counts (+90 each, 0 down).
- Run B moves by the same shapes and counts on the frozen banks (+90 files-only, +90 English, +90
  Spanish, 0 down).
- **No shape went down, in any bank or language, so there are no ids to list.**
- The instance-level gain is `level:instance:onyxia-s-lair`. The mounts are Summon Felsteed, Summon
  Dreadsteed, Summon Warhorse, Summon Charger, Translocation and Summon Forsaken Charger.

### Other cell changes (no real-answer change)

- **Lore falls by 85 per bank half.** The 59 flight and 24 profession questions now get one files
  claim instead of files plus lore or lore alone, and two of the mounts lose their lore pieces.
- **Files rises by 20 per bank half.** These are the profession questions that had only lore before.
- **Alias rows gain a curated piece.** 20 `alias:alias` rows add a curated claim (`C`) from #2018's
  alias work. None of the 9 alias misses becomes an answer: the curated piece names the place, not
  the predicate the question asks (#2033 covers this).

## Why today's bank hash changed

Today's banks have the same 2,792 and 7,460 question ids as 12-15, but new hashes. #2018 updated
`map.json` and `client-mounts.json`, which the bank reads for answer keys. Seven files-only
questions gained an answer key, and their Spanish copies did the same:

- `level:instance:onyxia-s-lair` (key "60", from the map entrance levels)
- six `riding-skill:mount` questions (key "0", from the mount table)

Rebuilding the files-only bank from the game files at 271997e25 (main just before #2018) with
today's code gives `25c4cda2…`, the 12-15 hash. So the bank change is only these seven keys.

## Gap report

`question-gaps-2026-12-17.md` is regenerated with `kb/scripts/question-gaps.mjs` from the new
baseline. Two runs produced byte-identical output (sha256 `33149b6a…`).

**Read its tables, not its opening prose.** The script computes every table from the baseline, but
some sentences are fixed text written for the 12-16 report. They still quote 12-15 numbers:

- the opening line ("answers #1997 from the #1996 baseline");
- the **Headline** paragraph (2,053 of 2,792; 4,302 of 7,460; the gap list with flight 59,
  professions 24, mounts 6, instance levels 3);
- "Five talent questions per language were removed in C; the missing-key cause falls from 64 to 59";
- the replay paragraph under the five fix groups (180 real answers, 4,083 to 4,263);
- the reproduction command, which names the 12-15 baseline.

This issue rules out code changes, so the script is left as it is. Making that prose follow the
baseline is a small separate change. The current misses by cause, from the report's own tables:

| Run | Lang | Answered | Missed | U | C | D | P | S | K |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| C files | en | 2,143/2,792 | 649 | 129 | 257 | 75 | 149 | 39 | 0 |
| C bilingual | en | 2,249/3,752 | 1,503 | 129 | 1,051 | 135 | 149 | 39 | 0 |
| C bilingual | es | 2,233/3,708 | 1,475 | 129 | 1,042 | 135 | 149 | 20 | 0 |

The files-only misses left are boss drops (316: 68 U, 248 C), achievement criteria (149, held by
policy), boss locations (76: 48 U, 28 D), zone levels (46), topics (34), item categories (17),
aliases (9) and instance levels (2).

## Reproducing this report

Same as "Reproducing this report" in the 12-15 report, with these differences:

- `NEW` is a worktree of main at 02746a5b6 (game files tree `9a7077d12f738697bd064cb3bc56880074d0f7d5`).
- Only the banks block (for the frozen banks) and Runs B and C are needed. The control and Run A are
  not re-run.
- Today's bank hashes are `265255db83199170532c3b39780b2e028916bd4d75c5e65958c8e35ed87a981d`
  (files-only, 2,792) and `7c9cad530dfe29fa4db761a6a7537ac22c10bfa0a1d2d5c49032fb3aa0b9827b`
  (bilingual, 7,460). The frozen bank hashes are unchanged (`2bc73249…` and `f565ae69…`).

Then regenerate the gap report:

```sh
node kb/scripts/question-gaps.mjs \
  --baseline docs/evals/question-eval-2026-12-17-answerability.json \
  --out docs/evals/question-gaps-2026-12-17.md \
  --date 2026-12-17
```

| Run | Bank | `resultsSha256` |
|---|---|---|
| B | frozen files-only | `f25f19783b6871850ae4e23ad12fe8946786eb7da8e585f57974c9395c025dbb` |
| B | frozen bilingual | `cc57c4277d5c51784e89570ade90611bce74b4723d17d1878292ecd125727a57` |
| C | today's files-only | `28a19653c63ae0fef11dbf331d9ae39f2750ce79981fc63fbb477020cbeca1cb` |
| C | today's bilingual | `332040f7bd6b87dff5bbe5593e20914cf4553f17ba60777610ad8d576cda299d` |

## Tests

`npm test` in `kb` passes on 02746a5b6: 230 files, with 2,703 tests passed and 2 skipped.
