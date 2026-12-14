# WoWState field parity and Everloot progression scoring

**Goal** — Cover every WoWState v1.1.3 data field that the WoW: Forever client or Blizzard's Forever profile API can supply. Provide usable character details, source-backed progression scores, and a separately validated path to ranking.

**Platform** — WoW: Forever Interface 16001. A Retail-only API has an explicit unsupported state on Forever. A field is complete when it has a documented source, a bounded capture, a typed consumer or a deliberate local-only destination, and test evidence for its unavailable and empty states.

**Privacy** — Core character data can appear on the owner's private website and in scoped tools. Bag and bank counts need separate opt-in. Macro text, precise player coordinates and mail remain local, and no private field is a public ranking input by implication. The Blizzard-first decision continues to govern overlapping fields.

[Tagged WoWState schema](https://github.com/briansunter/wow-state/blob/v1.1.3/.agents/skills/wow-state/references/schema.md) · [Prior field overlap](../../../research/2026-12-07-wowstate-evaluation.md#feature-by-feature-overlap-with-everloot) · [Existing character implementation plan](2026-12-07-character-details-and-progression.md)

## Implemented in this worktree

- The addon and Desktop report the latest condition capture for all 20 slots. The owner website and scoped character tools read the same timestamped data through private sync after the player enables Equipment condition and captures again. Blizzard still supplies equipment metadata. An empty slot, a broken item at zero, and an unevaluated durability value have distinct results.
- The addon confirms lockouts from the instance-info response. A complete empty response replaces a prior capture. An unreadable response keeps the last complete state. Individual boss flags sync only when all names and flags match the saved encounter counts. Exact reset and available IDs appear in the owner projection. Extra live lockout details such as extended state, group size and saved world bosses are currently local.
- Active quest IDs and names and collected mount IDs and names enter the owner profile from separate Blizzard capture timestamps. Active quests have a reported status of `in_progress`. Addon journal objectives and finer quest states still need a separate source contract.
- The owner profile and scoped character tools show boss-by-boss dungeon checklists, the tracked attunement score, and lockout readiness. Each component has its own provenance. The public scoring implementation remains a later stage.

## Parity checklist

| Data family | What the completed contract must include | Where it lives and what remains |
| --- | --- | --- |
| Identity | Name, realm, class token/display, race, faction, level, current/cap XP, rested XP, copper, hearth, guild, PvP flag, total and level playtime | Existing roster/Armory covers most basics. Confirm guild rank index and PvP flag. Use request/response playtime with a timestamp and suppressed spam. Keep present balance separate from lifetime gold statistics. |
| Location | Zone, subzone, map ID/name, continent or instance, instance type and difficulty, player position, and minimap/real-zone variants | Coarse zone and hearth already exist. Player coordinates stay local. Capture native area state with client restrictions and distinguish map coordinates from navigation targets. |
| Attributes and resources | Effective/base/buffed stats, armor parts and resistances, max/current health and power, primary/secondary resource types, defense and block, current/base movement and item-level variants | Live roster and Armory cover subsets. Audit all remaining supported getters per class. Never replace unreadable values with zero. |
| Combat ratings and output | Attack-power components, ranged and melee damage and speeds, hit/crit/haste by attack type, armor penetration, expertise, school spell power/crit, regen, healing, and client-dependent modern ratings | Reuse current sheet and retired tested read logic without its upload paths. Keep build-specific and unavailable states. Combat-only fields are context for the character display. |
| Equipment | Every supported slot with slot ID/name, state, item ID/name, quality, local link, item level, current/max durability and capture time | All 20 slots captured in the addon, with a narrow, owner-only condition snapshot for Desktop, the site and scoped tools. Armory remains the authority for public equipment. Native verification still needs zero durability, empty and unavailable slots and delayed item cache. |
| Bags and bank | Bag/slot layout, equipped bag identity and slot mapping, item name/link/quality/ID/count, each capture time, empty vs unopened | Count sync already exists and stays counts-only. Full bag layout and metadata can enrich local views or a scoped local export. Reagent/Warband bank needs its actual client capability. Mail remains local. |
| Professions and skills | Rank, maximum and modifiers, weapon and primary/secondary skills, native skill-line IDs, known recipes, learned counts and coverage, API/capture age | Reuse roster, crafting and cooldowns. Distinguish unopened trade skill from verified no recipes. Add source-only skill details after real client verification. |
| Talents | Active group, tree and talent ranks, level/points/unspent, applicable choices, native loadout string and hero specialization where supported | Existing Forever talent read and export plus Armory. Include applicable node choices only from a verified native source. No Retail hero-spec assumptions. |
| Spellbook and action bars | Spell IDs, names, ranks, type, passive flag and skill-line metadata, action slots/types/IDs/labels/text | Live Setup exists. Finish typed supported readers and distinguish hidden/passive and truly empty entries. Decide exposure field by field. |
| Macros | Counts by scope, index, name, body, and clear reveal state | Local explicit reveal. Keep the text outside SavedVariables upload, share cards, owner site and remote plugins. |
| Active quests | Title, ID, level, completion/failure status and available flags/objectives | The guarded addon journal sees the current character. The owner site and tools now show Blizzard's separate in-progress list with its own capture time. Objective progress and finer statuses still need a native source. |
| Completed quests | Actual distinct IDs, available count, source, truncation and applicable faction/class chains | Existing Armory cap is 3,000. Report a bounded list honestly and use the separate Blizzard lifetime statistic under its own label. Never score a missing or truncated negative as a failure. |
| Reputations | Faction ID/name, tier/header, progress and thresholds | Existing Collection/Armory. Preserve different faction types and supported progress ranges. |
| Currencies | Currency ID/name, amount/cap and account or character scope | Local wallet exists. Verify both API variants, valid zero and unavailable amount. Gold remains its own metric. |
| Auras | Helpful/harmful status, spell ID/name, stacks, duration, remaining time and source as supported | On-demand local read with combat restrictions. These transient values are not evidence of past performance. |
| Collections | Owned mounts and available IDs/names, mount count, achievement points and applicable achievement details | Existing Collection and Armory summaries. Expand only verified Blizzard fields and preserve meaningful zero. |
| PvP | Honor, rank, maximum/rank progression, current and previous HK/DK counters, season and rated brackets where available | Current Armory covers HK/rank. Retain Forever-specific source evidence and don't map Retail arena/bracket shapes when unsupported. |
| Raid and dungeon lockouts | Saved-instance and map IDs separately, difficulty ID/name, raid flag, extension, group size, boss totals and results, reset seconds and absolute reset, capture completeness | Existing raids consent carries exact reset, known identifiers, confirmed empty replacements and consistent named encounter flags. Extension, raid type, group size and saved world bosses still need live verification and typed remote coverage. |
| World boss and Retail endgame | Saved world bosses, Mythic+ score/keystone/history, Great Vault progress | Verify any supported Forever world-boss API separately. Report Retail-only systems as unavailable on Forever. Keep feature status distinct from a known empty list. |
| Active pet | Name/family/type/level, health, power, XP, happiness, loyalty, damage modifier, attack power components, armor | Live Setup covers a subset. Probe specialized fields on classes/pets that can supply them. |
| Capture and history | Per-section source and age, build/interface, partial or degraded reason, snapshot/session lineage, caps, prior capture preservation | Existing backup and dates are a starting point. Build a typed local projection for reusable records under the selected account file and character. Keep older saves readable. Record why each field stayed unknown. |

## Public rankings decision

Accepted on 2026-12-07. Publish separate rankings for dungeon and raid progression, quest completion, and encounter performance. No public rank uses a combined score. Show lockouts as readiness evidence on profiles where the player shares them.

| Ranking | Eligible evidence | Before launch |
| --- | --- | --- |
| Dungeon and raid progression | Distinct season-eligible clears with independent confirmation of the player's participation. Lockouts may corroborate an already attributable clear. | Validate individual kill and witness records against the pinned encounter catalog, difficulty, and season. Confirm that repeated kills and lockout updates leave points unchanged. |
| Quest completion | Distinct completed quest IDs from Blizzard against a versioned checklist that applies to the character. | Choose the public quest catalog and comparable groups. Withhold an exact rank for missing or truncated evidence. Label the existing lifetime quest-activity statistic separately. |
| Encounter performance | Attributable, validated run or pull results compared within the same encounter or route, difficulty, ruleset, role when applicable, and group size. | Check start and end evidence, role attribution, publication permission, duplicate reports, and when cohort or formula versions change. |

Where a player shares lockouts, show the currently saved instance, observed boss progress, and reset using the fields allowed by that surface. Lockouts do not award ranking points. Private per-boss lockouts and equipment condition stay on the owner profile and in scoped tools under the existing sharing rules.

## Owner previews and score evidence

- **Dungeon progression preview** divides distinct defeated bosses by the existing dated, agreed dungeon boss checklist. It also reports how many dungeons have their full checklist in the character's linked lifetime history. Duplicate kills and repeated difficulties cannot increase counts. A completed checklist can represent multiple visits and does not establish a timed run.
- **Quest progression preview** divides distinct evidenced step IDs by the released, faction-applicable tracked attunement checklist. It shows the number of distinct reported completed quest IDs separately. A capped history supplies a lower bound and no exact preview percentage. Do not present this as all quests in Azeroth.
- **Lockout readiness** shows active saved instances, bosses remaining and the next exact reset. A lockout can support a current-progression view and cross-check a specific observed encounter when native evidence matches. It never gives another point for the same clear, implies who killed a boss, or measures damage, healing or skill.
- **Encounter performance** requires an attributable run or pull, validated start/end or meter evidence, owner permission, matched role/map/difficulty/build/size and cross-install deduplication. Raw output and duration remain separate from progression. Gear and durability describe preparation and should be shown as context. The existing proposed Everloot Score excludes combat metrics and has no production loader.
- **Boards** keep hidden and frozen characters, unsupported components, and missing evidence out of ranking. Preserve season and ruleset splits and version each catalog and formula. Existing public gear, quest-activity and guild rankings keep their current rules until their own implementation changes.

[Existing score library and open owner calls](../../design/2026-11-02-everloot-score.md) · [Existing dungeon and guild methodology](../../PROGRESSION.md)

## Delivery and acceptance order

1. Ship the owner dungeon/quest previews and exact lockout read without changing public rankings. Test tracked deduplication, no history, confirmed empty, quest caps, source labels and the reset boundary. Verify the same selected character through the owner site and plugin.
2. Verify complete slot state and lockout evidence against the client. Include broken gear with zero durability, an item without durability, empty slots, delayed item cache, alternate characters, extended saves, per-boss flags, current resets and an observed empty lockout response. Record the API and build for every field.
3. Complete remaining addon and Armory fields by the checklist. Verify capability groups across classes, bank state and client changes. Extend private source-only sync for fields the site lacks, such as slot condition, with separate visibility and capture status. Reuse the existing owner consent, deletion, read scope and cross-account test pattern.
4. Build versioned season-eligible progression inputs to the existing scoring library. Record distinct boss, instance, and difficulty identities, catalog revisions, witness independence, and finishing-boss and tier rules. Verify a matched witnessed kill, a late witness, a reported but unconfirmed kill, and a reset with no new credit. Validate the separate quest board against its public catalog with duplicate, missing, and truncated inputs.
5. Establish performance measurement on test runs and verify comparable cohorts. Test opt-in, hide, freeze, withdrawal, and invalidation for each board before enabling it. Rerun lockout fixtures to verify that readiness updates leave all three ranks unchanged.

### Offline ranking replay

Build the first scoring pass around the approved separate boards. Use the existing witness-checked scorer for progression and Blizzard completed IDs for a supplied quest checklist. For performance, replay group clear time as a test metric. Compare times only within the same season, ruleset, encounter, map, difficulty, group size, and client build. Group time is a shared result. It assigns no individual damage, healing, or skill score.

Run `npm --prefix kb run replay:rankings` from the repository root. The replay uses synthetic inputs and reads no account data. Its output identifies the score and checklist versions, group clear times, and the result of comparing rankings before and after a lockout change.

- The focused tests cover a witnessed kill, an aggregate-only report, partial or capped quest evidence, and a measured zero quest result.
- They verify timing cohorts, tied results, repeated and conflicting reports, and public opt-in, hide and freeze behavior per board.
- The same fixture produces identical rankings before and after a lockout change. Progression can be unavailable while quests and timed results still rank independently.

Before connecting live inputs, supply independently witnessed kill events, a published quest checklist with fresh Blizzard coverage, and validated timed pull records. The addon still has run and pull recording gated off. This replay does not turn on capture or add a public route.

### Review checks for rollout

- Scope progression witnesses and repeats to map, encounter and difficulty. Check the cutoff against both event capture and receipt. Treat contradicting validated records of the same pull as unresolved before considering eligibility.
- Bind detailed lockouts and equipment condition to the exact saved-character link. Strip individual lockout encounters from the public facts view. Preserve a confirmed empty lockout and its capture date in the addon, Desktop, and website.
- Check grant withdrawal while a link is frozen, a quota window interrupted by another character's denied preflight, and a computer clock set ahead of the game. Older stock and equipment snapshots remain readable locally. Cloud sync requires a new game-server-timed capture.
- Reconnect existing Armory associations before showing active quests and mounts privately. The new association pins the Blizzard character ID. A reused slug cannot inherit it, and a temporary crawler failure only reuses data from the same character. Prior private Armory sections expire independently after 30 days.
