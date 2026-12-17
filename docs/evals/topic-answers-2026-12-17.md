# Topic answers, 2026-12-17

Issue #2036, part of #1995. Follow-up to the "Topic questions" gap in `question-gaps-2026-12-16.md`.

The bilingual bank has 56 broad topic questions. 49 had no real answer (34 English, 15 Spanish). `answer_sources`
now answers a broad question from a short table in `kb/src/topic-answers.ts` when an Everloot page already says the
answer. Each entry is written from that page's text, links to it, and has an English and a Spanish version. A dated
number carries its date. A question no entry matches goes on to the usual evidence search, unchanged.

## Result

Release `2026-11-01-everloot-public.sqlite`, `answer_sources` limit 8, offline (no player uploads). A real answer is
a question whose evidence answers what was asked (`question-eval`). Before is `origin/main`; after is this branch.

| Bank | Language | Questions | Before | After | Rate before | Rate after |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Files-only | English | 2,792 | 2,143 | 2,149 | 76.76% | 76.97% |
| Bilingual | English | 3,752 | 2,249 | 2,255 | 59.94% | 60.10% |
| Bilingual | Spanish | 3,708 | 2,233 | 2,237 | 60.22% | 60.33% |
| Bilingual | Both | 7,460 | 4,482 | 4,492 | 60.08% | 60.21% |

10 topic questions gain a real answer. No question loses one, and no other question's answer or evidence changes.

## Answered (10)

| Id | Language | Source page |
| --- | --- | --- |
| what-is-wow-forever | English | `/wow-forever` |
| que-es-wow-forever | Spanish | `/wow-forever` |
| when-does-forever-launch | English | `/wow-forever#launch` (quotes Blizzard's announcement) |
| cuando-sale-forever | Spanish | `/wow-forever#launch` (quotes Blizzard's announcement) |
| what-is-everloot | English | `/about` |
| que-es-everloot | Spanish | `/about` |
| how-does-the-everloot-addon-work | English | `/docs/how-it-works` |
| does-everloot-read-my-character-data | English | `/docs/guides/privacy` |
| everloot-lee-los-datos-de-mi-personaje | Spanish | `/docs/guides/privacy` |
| which-faction-has-more-players | English | `/news/wow-forever-most-played-class-race-census` (dated 2026-12-10) |

The addon and privacy answers keep the pages' distinction: the preview is on the website's upload page, and the
optional Desktop App can upload after you log out and shows what leaves your computer. It never sends named data, and
it syncs a linked character's own boss kills. The character-data answer matches only questions about reading or seeing
character data. General questions such as "does Everloot collect my information" go to the normal search.

The launch date comes from the site's launch data, so the answer and the `/wow-forever` page cannot disagree. The
faction answer gives the census numbers with their week and install count, and says they are not a server
population, as the post does.

## Left (39)

No entry is added where no Everloot page states the answer. Each of these needs a page first.

| Id | Language | Cause |
| --- | --- | --- |
| is-forever-the-same-as-classic | English | No published Everloot answer. |
| what-changed-in-the-last-patch | English | `/changes` is a live list, not a fixed answer; it would go stale. |
| what-is-the-best-class-for-a-new-player | English | The class chooser page is an unpublished draft, and it declines to rank classes. |
| cual-es-la-mejor-clase-para-empezar | Spanish | Same as above. |
| which-class-is-best-for-farming-gold | English | No published Everloot answer. |
| how-do-i-make-gold-at-level-60 | English | The gathering-for-gold guide is general, not level 60, and says gold per hour is not recorded. |
| como-hago-oro-en-level-60 | Spanish | Same as above. |
| fastest-way-to-level-1-to-60 | English | Only a third-party route page; the Everloot leveling guide is a draft. |
| cual-es-la-ruta-mas-rapida-para-subir-de-1-a-60 | Spanish | Same as above. |
| what-professions-should-a-mage-take | English | No published Everloot answer. |
| what-professions-make-the-most-gold | English | No published Everloot answer. |
| que-profesiones-dan-mas-oro | Spanish | No published Everloot answer. |
| where-do-i-learn-riding | English | No published Everloot answer. |
| donde-aprendo-riding | Spanish | No published Everloot answer. |
| how-much-does-a-mount-cost | English | No published Everloot answer; a price would need a source. |
| cuanto-cuesta-un-mount | Spanish | Same as above. |
| how-do-i-get-to-stranglethorn-vale | English | The map page says boats and zeppelins are not drawn. |
| como-llego-a-stranglethorn-vale | Spanish | Same as above. |
| how-do-i-get-from-orgrimmar-to-thunder-bluff | English | No published Everloot answer. |
| where-is-the-auction-house-in-orgrimmar | English | No published Everloot answer. |
| what-addons-should-i-use | English | The addon pages list addons; they do not recommend any. |
| que-addons-debo-usar | Spanish | Same as above. |
| is-polestar-still-maintained | English | The page shows live repository data only, with no written statement. |
| how-many-players-are-on-the-realm | English | The census counts Everloot installs, not a server population. |
| what-is-the-price-of-arcanite-bar | English | Prices are observed data on live pages, not a fixed answer. |
| how-much-is-black-lotus | English | Same as above. |
| cuanto-cuesta-black-lotus | Spanish | Same as above. |
| what-buffs-does-a-paladin-bring-to-a-raid | English | Only a game-file tool and a draft page; game-file values are unconfirmed. |
| que-buffs-trae-un-paladin-al-raid | Spanish | Same as above. |
| which-talents-should-a-fire-mage-take | English | Talents come from game files (unconfirmed); no published build. |
| best-warrior-tank-build | English | Same as above. |
| how-do-i-unlock-the-blackrock-depths-bar | English | No published Everloot answer. |
| do-i-need-a-key-for-scholomance | English | No published Everloot answer. |
| necesito-llave-para-scholomance | Spanish | No published Everloot answer. |
| what-reputation-do-i-need-for-thorium-brotherhood | English | No published Everloot answer. |
| how-do-i-get-exalted-with-timbermaw | English | No published Everloot answer. |
| when-is-the-next-holiday | English | Holidays come from game files (unconfirmed), and the written line is out of date. |
| what-happened-to-onyxia | English | Only draft pages. |
| why-is-stratholme-in-ruins | English | Only draft pages. |

The site has no Spanish copy. The Spanish answers are written in Spanish from the same page facts, keep the same
sources, and link to the English page.

## How a match is credited

`question-eval` credits a topic answer only when the evidence is the curated claim the table returns for that same
question. A curated claim does not answer any other question through this path.

## Rerun

```sh
cd kb
npm run kb -- question-eval <bank.jsonl> --db <release.sqlite> --limit 8 --json after.json
```
