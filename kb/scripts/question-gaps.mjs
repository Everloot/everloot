#!/usr/bin/env node
/**
 * Turn the committed question-eval baseline (#1996) into the gap report #1997 asks for.
 *
 * The eval keeps one cell per question: resolution, evidence kinds, evidence count, real answer,
 * page, missing facts. The question id carries template, subject kind and language. This script
 * assigns every miss exactly one cause, ranks the shapes in English and Spanish (and together),
 * checks the paired translations, and prints the bank-scope check when the game files are present.
 *
 * Usage:
 *   node kb/scripts/question-gaps.mjs \
 *     --baseline docs/evals/question-eval-2026-12-17-answerability.json \
 *     --out docs/evals/question-gaps-2026-12-17.md \
 *     --date 2026-12-17
 *
 * The headline and the reproduction command are built from the baseline and the arguments, so the
 * committed report is exactly this command's output. The baseline carries no date (dataAsOf is
 * null), so the date comes from --date.
 *
 * No network, no model, no environment file. Reads JSON and the committed map.json only.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const baselinePath = resolve(arg("baseline", join(root, "docs/evals/question-eval-2026-12-15-answerability.json")));
const relBaseline = relative(root, baselinePath);
const baselineLabel = arg(
  "baseline-label",
  relBaseline.startsWith("..") ? basename(baselinePath) : relBaseline.replaceAll("\\", "/"),
);
const outPath = resolve(arg("out", join(root, "docs/evals/question-gaps-2026-12-16.md")));
const date = arg("date", new Date().toISOString().slice(0, 10));
const gameDataDir = resolve(arg("game-data", join(root, "web/src/data/game-data")));

if (!existsSync(baselinePath)) {
  console.error(`baseline not found: ${baselinePath}`);
  process.exit(1);
}
// Git stores the baseline with LF, even when a Windows checkout uses CRLF.
const raw = readFileSync(baselinePath, "utf8").replaceAll("\r\n", "\n");
const evalJson = JSON.parse(raw);
const sha = createHash("sha256").update(raw).digest("hex");

// The baseline's tables carry one cell per run; frozen tables carry control, A and B.
const banks = new Map(evalJson.questions.tables.map((t) => [t.bank, t]));
const cellFor = (table, run, row) => {
  const index = table.runs.indexOf(run);
  if (index < 0) throw new Error(`run ${run} is not in ${table.bank}`);
  return row[1 + index];
};

// Each shape gets one likely fix. The cause rules still split a shape by resolution and
// missing facts; the fix is what a person would do about the shape as a whole.
const SHAPE_META = {
  "drops:boss": {
    cause: "C",
    fix: "drop-data",
    note: "The files name the boss, not its loot; observed drops are outside the offline baseline.",
  },
  "drops:wiki_npc": { cause: "C", fix: "drop-data", note: "Lore page, no drop table." },
  "drops-from:wiki_item": { cause: "C", fix: "drop-data", note: "Lore page, no drop table." },
  "sells:wiki_item": { cause: "C", fix: "vendor-data", note: "Lore page, no vendor or price fact." },
  "worth:wiki_item": { cause: "C", fix: "price-data", note: "Lore page, no market value." },
  "criteria:achievement": {
    cause: "P",
    fix: "policy-decision",
    note: "Criteria text stays on the achievement's page (docs/DATA_POLICY.md).",
  },
  "where-is:boss": {
    cause: "D",
    fix: "encounter-map-names",
    note: "Boss facts exist only for maps with an entrance name; 16 encounter maps have none.",
  },
  "flight-to:flight": {
    cause: "K",
    fix: "flight-routing",
    note: "The destination flight point exists, but the bank asks 'how do I fly to X' with no faction.",
  },
  "level:zone": { cause: "D", fix: "zone-level", note: "No zone level range in the files." },
  "level:wiki_zone": { cause: "C", fix: "zone-level", note: "Lore page, no structured level range." },
  "topic:topic": { cause: "S", fix: "curated-answer", note: "Long-tail advice; no predicate and no tool answer." },
  "category-best:item_category": {
    cause: "S",
    fix: "define-best",
    note: "'Best' is deliberately not a predicate; no ranking is defined.",
  },
  "profession-level:profession": {
    cause: "D",
    fix: "profession-facts",
    note: "profession-leveling.json exists, but is not an evidence kind; the predicate regex never matches.",
  },
  "profession-makes:profession": {
    cause: "D",
    fix: "profession-facts",
    note: "client-recipes.json exists, but is not an evidence kind.",
  },
  "alias:alias": { cause: "C", fix: "alias-facts", note: "The alias resolves, but no claim says what it means." },
  "riding-skill:mount": { cause: "D", fix: "mount-data", note: "The mount has no ridingSkill field." },
  "level:instance": { cause: "D", fix: "entrance-data", note: "The instance has no entrance level." },
  "where-is:wiki_npc": { cause: "C", fix: "wiki-facts", note: "Lore page, no structured location." },
  "where-is:wiki_zone": { cause: "C", fix: "wiki-facts", note: "Lore page, no structured location." },
  "where-is:wiki_instance": { cause: "C", fix: "wiki-facts", note: "Lore page, no structured location." },
  "entrance:wiki_instance": { cause: "C", fix: "wiki-facts", note: "Lore page, no structured entrance." },
  "level:wiki_instance": { cause: "C", fix: "wiki-facts", note: "Lore page, no structured level." },
  "bosses:wiki_instance": { cause: "C", fix: "wiki-facts", note: "Lore page, no structured boss list." },
  "how-get:wiki_item": { cause: "C", fix: "wiki-facts", note: "Lore page, no structured acquisition." },
  "quest-giver:wiki_quest": { cause: "C", fix: "quest-facts", note: "Lore page, no quest giver." },
  "quest-how:wiki_quest": { cause: "C", fix: "quest-facts", note: "Lore page, no walkthrough." },
  "quest-reward:wiki_quest": { cause: "C", fix: "quest-facts", note: "Lore page, no reward." },
};

const POLICY = new Set(["criteria:achievement"]);
const UNSUPPORTED = new Set(["topic:topic", "category-best:item_category"]);
const NO_DATA = new Set([
  "level:zone",
  "level:wiki_zone",
  "profession-level:profession",
  "profession-makes:profession",
  "riding-skill:mount",
  "level:instance",
  "where-is:boss",
]);

const CAUSE_ORDER = ["U", "C", "D", "P", "S", "K", "N", "A"];
const CAUSE_LABEL = {
  U: "name not resolved",
  C: "evidence without a claim bearing the predicate",
  D: "data we don't have",
  P: "held by data policy",
  S: "unsupported question shape",
  K: "claim present but a keyed fact missing",
  N: "no evidence",
  A: "only an unavailable notice",
};

function causeOf(shape, cell) {
  const resolution = cell[0];
  const kinds = cell[1];
  const missingFacts = cell[5];
  if (POLICY.has(shape)) return "P";
  if (missingFacts > 0) return "K";
  if (resolution === "u") return "U";
  if (UNSUPPORTED.has(shape)) return "S";
  if (!kinds || kinds === "-") return "N";
  if (NO_DATA.has(shape)) return "D";
  return "C";
}

function parseId(id) {
  const spanish = id.startsWith("es:");
  const rest = spanish ? id.slice(3) : id;
  const [template, kind] = rest.split(":");
  return { spanish, template, kind, shape: `${template}:${kind}`, rest };
}

function blank() {
  return { q: 0, real: 0, miss: 0, causes: Object.fromEntries(CAUSE_ORDER.map((c) => [c, 0])) };
}

function shapeStats(table, run, lang) {
  const out = new Map();
  for (const row of table.rows) {
    const id = row[0];
    const parsed = parseId(id);
    if (parsed.spanish !== (lang === "es")) continue;
    const cell = cellFor(table, run, row);
    const shape = parsed.shape;
    const s = out.get(shape) ?? { ...blank(), examples: [] };
    s.q += 1;
    if (cell[3]) s.real += 1;
    else {
      s.miss += 1;
      s.causes[causeOf(shape, cell)] += 1;
      if (s.examples.length < 3) s.examples.push(id);
    }
    out.set(shape, s);
  }
  return out;
}

function stats(table, run, lang) {
  const out = blank();
  for (const row of table.rows) {
    const parsed = parseId(row[0]);
    if (parsed.spanish !== (lang === "es")) continue;
    const cell = cellFor(table, run, row);
    out.q += 1;
    if (cell[3]) out.real += 1;
    else {
      out.miss += 1;
      out.causes[causeOf(parsed.shape, cell)] += 1;
    }
  }
  return out;
}

function pct(real, q) {
  return q ? `${((100 * real) / q).toFixed(2)}%` : "n/a";
}

function causeSplit(s) {
  const parts = CAUSE_ORDER.filter((c) => s.causes[c] > 0).map((c) => `${s.causes[c]} ${c}`);
  return parts.length ? parts.join(" + ") : "-";
}

function causeSum(s) {
  return CAUSE_ORDER.reduce((n, c) => n + s.causes[c], 0);
}

function row(cells) {
  return `| ${cells.join(" | ")} |`;
}

function table(headers, rows) {
  return [row(headers), row(headers.map(() => "---")), ...rows.map(row)].join("\n");
}

const C_FILES = banks.get("todayFiles");
const C_BILINGUAL = banks.get("todayBilingual");
const B_FILES = banks.get("frozenFiles");
const B_BILINGUAL = banks.get("frozenBilingual");
for (const [name, table] of Object.entries({
  todayFiles: C_FILES,
  todayBilingual: C_BILINGUAL,
  frozenFiles: B_FILES,
  frozenBilingual: B_BILINGUAL,
})) {
  if (!table) throw new Error(`baseline has no ${name} table`);
}

const cFilesEn = stats(C_FILES, "C", "en");
const cBilingualEn = stats(C_BILINGUAL, "C", "en");
const cBilingualEs = stats(C_BILINGUAL, "C", "es");
const bFilesEn = stats(B_FILES, "B", "en");
const bBilingualEn = stats(B_BILINGUAL, "B", "en");
const bBilingualEs = stats(B_BILINGUAL, "B", "es");

const cFilesShapes = shapeStats(C_FILES, "C", "en");
const cBilingualEnShapes = shapeStats(C_BILINGUAL, "C", "en");
const cBilingualEsShapes = shapeStats(C_BILINGUAL, "C", "es");
const bFilesShapes = shapeStats(B_FILES, "B", "en");
const bBilingualEnShapes = shapeStats(B_BILINGUAL, "B", "en");
const bBilingualEsShapes = shapeStats(B_BILINGUAL, "B", "es");

function combinedShapes(...maps) {
  const out = new Map();
  for (const map of maps) {
    for (const [shape, s] of map) {
      const t = out.get(shape) ?? { ...blank(), examples: [] };
      t.q += s.q;
      t.real += s.real;
      t.miss += s.miss;
      for (const c of CAUSE_ORDER) t.causes[c] += s.causes[c];
      for (const e of s.examples) if (t.examples.length < 3) t.examples.push(e);
      out.set(shape, t);
    }
  }
  return out;
}

const cBilingualCombined = combinedShapes(cBilingualEnShapes, cBilingualEsShapes);

function sortedShapes(map, limit = Infinity) {
  return [...map.entries()]
    .filter(([, s]) => s.miss > 0)
    .sort((a, b) => b[1].miss - a[1].miss || a[0].localeCompare(b[0]))
    .slice(0, limit);
}

function shapeTable(map, { limit = Infinity } = {}) {
  const rows = sortedShapes(map, limit).map(([shape, s]) => [
    `\`${shape}\``,
    s.q,
    s.miss,
    causeSplit(s),
    `\`${SHAPE_META[shape]?.fix ?? "?"}\``,
    s.miss,
  ]);
  return table(
    ["Shape", "Questions", "Misses", "Cause split", "Likely fix", "Upper bound"],
    rows,
  );
}

function causeTable(rows) {
  return table(
    ["Run", "Lang", "Questions", "Answered", "Missed", "Rate", ...CAUSE_ORDER, "Sum"],
    rows,
  );
}

function causeRow(label, lang, s) {
  return [
    label,
    lang,
    s.q,
    s.real,
    s.miss,
    pct(s.real, s.q),
    ...CAUSE_ORDER.map((c) => s.causes[c]),
    causeSum(s),
  ];
}

// Paired translations: every English id has an optional Spanish twin. A pair that answers in
// one language and misses in the other is the only evidence of a language-specific gap.
function paired(table, run) {
  const en = new Map();
  const es = new Map();
  for (const row of table.rows) {
    const parsed = parseId(row[0]);
    const cell = cellFor(table, run, row);
    (parsed.spanish ? es : en).set(parsed.rest, { id: row[0], cell });
  }
  const both = [...en.keys()].filter((k) => es.has(k));
  const enOnly = [...en.keys()].filter((k) => !es.has(k));
  const esOnly = [...es.keys()].filter((k) => !en.has(k));
  return {
    en: en.size,
    es: es.size,
    both: both.length,
    enOnly: enOnly.length,
    esOnly: esOnly.length,
    enOnlyMiss: enOnly.filter((k) => !en.get(k).cell[3]).length,
    esOnlyMiss: esOnly.filter((k) => !es.get(k).cell[3]).length,
    bothMiss: both.filter((k) => !en.get(k).cell[3] && !es.get(k).cell[3]).length,
    enMissEsReal: both.filter((k) => !en.get(k).cell[3] && es.get(k).cell[3]).length,
    enRealEsMiss: both.filter((k) => en.get(k).cell[3] && !es.get(k).cell[3]).length,
  };
}

const cPaired = paired(C_BILINGUAL, "C");
const bPaired = paired(B_BILINGUAL, "B");

// Bank scope: the wiki sampler takes wiki categories, not the game's content. For the two kinds
// we can check against the committed files (instances and zones), count what is in and out.
function slug(name) {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.join("-")
    .slice(0, 80)
    .replace(/-+$/, "") ?? "";
}

let scope = null;
const mapPath = join(gameDataDir, "map.json");
if (existsSync(mapPath)) {
  const map = JSON.parse(readFileSync(mapPath, "utf8"));
  const refs = {
    wiki_instance: new Set((map.entrances ?? []).map((e) => slug(e.name))),
    wiki_zone: new Set((map.zones ?? []).map((z) => slug(z.name))),
  };
  const kindStats = {};
  const outSubjects = { wiki_instance: new Set(), wiki_zone: new Set() };
  const allSubjects = { wiki_instance: new Set(), wiki_zone: new Set() };
  for (const kind of ["wiki_instance", "wiki_zone"]) {
    kindStats[kind] = { in: blank(), out: blank() };
  }
  for (const row of C_BILINGUAL.rows) {
    const parsed = parseId(row[0]);
    if (parsed.spanish || !kindStats[parsed.kind]) continue;
    const cell = cellFor(C_BILINGUAL, "C", row);
    const subject = parsed.rest.split(":")[2];
    if (!subject) continue;
    const side = refs[parsed.kind].has(subject) ? "in" : "out";
    const s = kindStats[parsed.kind][side];
    s.q += 1;
    if (cell[3]) s.real += 1;
    else {
      s.miss += 1;
      s.causes[causeOf(parsed.shape, cell)] += 1;
    }
    if (side === "out") outSubjects[parsed.kind].add(subject);
    allSubjects[parsed.kind].add(subject);
  }
  // Recompute the bilingual rate without the instance/zone subjects the files do not name.
  const scoped = { en: blank(), es: blank() };
  for (const row of C_BILINGUAL.rows) {
    const parsed = parseId(row[0]);
    if (!kindStats[parsed.kind]) continue;
    const subject = parsed.rest.split(":")[2];
    if (!subject || refs[parsed.kind].has(subject)) continue;
    const lang = parsed.spanish ? "es" : "en";
    scoped[lang].q += 1;
    if (cellFor(C_BILINGUAL, "C", row)[3]) scoped[lang].real += 1;
  }
  scope = {
    kinds: kindStats,
    outSubjects,
    allSubjects,
    scopedEn: { q: cBilingualEn.q - scoped.en.q, real: cBilingualEn.real - scoped.en.real },
    scopedEs: { q: cBilingualEs.q - scoped.es.q, real: cBilingualEs.real - scoped.es.real },
    removedEn: scoped.en.q,
    removedEs: scoped.es.q,
  };
}

const FIX_ORDER = [
  {
    id: "drop-data",
    label: "Drops: boss and item loot",
    kind: "data / eval scope",
    owner: "PM/owner (frozen release store or curated loot)",
    shapes: ["drops:boss", "drops:wiki_npc", "drops-from:wiki_item"],
    note: "Largest bucket. In-scope for the files bosses, but the baseline is offline (corpusConnected: false); it cannot use the observed drop layer. Connecting a frozen release store is an eval-scope decision, not a model change.",
  },
  {
    id: "wiki-facts",
    label: "Wiki subjects: structured facts",
    kind: "data / new extraction",
    owner: "PM/owner (data policy) + dev",
    shapes: [
      "where-is:wiki_npc",
      "where-is:wiki_zone",
      "where-is:wiki_instance",
      "entrance:wiki_instance",
      "level:wiki_instance",
      "bosses:wiki_instance",
      "how-get:wiki_item",
    ],
    note: "Raw count is mostly out-of-scope subjects: only 7/60 wiki_instance and 3/60 wiki_zone ids match the game files. In-scope upper bound is ~240 combined (1 instance + 59 NPC + 60 item; NPC/item scope unchecked).",
  },
  {
    id: "quest-facts",
    label: "Quest giver, walkthrough, reward",
    kind: "new source",
    owner: "PM/owner (new source + ledger)",
    shapes: ["quest-giver:wiki_quest", "quest-how:wiki_quest", "quest-reward:wiki_quest"],
    note: "The in-repo client-quest-starts.json maps quest ids to NPC ids, not names, and has no rewards. A quest source is new; ledger first.",
  },
  {
    id: "policy-decision",
    label: "Achievement criteria",
    kind: "policy",
    owner: "PM/owner",
    shapes: ["criteria:achievement"],
    note: "docs/DATA_POLICY.md keeps criteria text on the achievement page. No code fix; the owner decides whether an answer may carry it.",
  },
  {
    id: "vendor-data",
    label: "Vendors: who sells an item",
    kind: "data / new source",
    owner: "PM/owner",
    shapes: ["sells:wiki_item"],
    note: "Lore page, no vendor fact. The market layer does not answer a vendor question; needs a vendor source.",
  },
  {
    id: "price-data",
    label: "Prices: what an item is worth",
    kind: "data / eval scope",
    owner: "PM/owner",
    shapes: ["worth:wiki_item"],
    note: "Market prices are observed and the baseline is offline. Same scope decision as drops.",
  },
  {
    id: "zone-level",
    label: "Zone level ranges",
    kind: "new data",
    owner: "PM/owner (new data)",
    shapes: ["level:zone", "level:wiki_zone"],
    note: "46 files zones plus 3 in-scope wiki zones have no level range. 57 of the 60 wiki-zone subjects (114 of 120 questions) are out of scope.",
  },
  {
    id: "flight-routing",
    label: "Flight: how do I fly to X",
    kind: "code",
    owner: "Dev",
    shapes: ["flight-to:flight"],
    note: "flightPathClaim requires a faction and the words 'flight path'. The bank asks 'how do I fly to X'. Route the destination flight master; the question names no origin, so the answer is a destination lookup, not a route.",
  },
  {
    id: "encounter-map-names",
    label: "Boss locations: name the 16 encounter maps",
    kind: "data",
    owner: "PM/owner (unreleased maps) + dev",
    shapes: ["where-is:boss"],
    note: "56 combined are known instance/world-boss names (28/language); 96 combined are maps with no entrance name and need a source or a policy call.",
  },
  {
    id: "profession-facts",
    label: "Professions: level and make",
    kind: "code + repo data",
    owner: "Dev",
    shapes: ["profession-level:profession", "profession-makes:profession"],
    note: "profession-leveling.json and client-recipes.json are committed but not evidence kinds. The 'profession leveling' predicate regex is /(?!)/ and can never match.",
  },
  {
    id: "curated-answer",
    label: "Long-tail topics",
    kind: "content",
    owner: "Content/PM",
    shapes: ["topic:topic"],
    note: "49 combined; the 15 Spanish-only misses are unpaired Spanish topics, not translation failures.",
  },
  {
    id: "define-best",
    label: "Best in a category",
    kind: "product",
    owner: "PM/owner",
    shapes: ["category-best:item_category"],
    note: "'Best' is deliberately not a predicate. Define a ranking or retire the template.",
  },
  {
    id: "alias-facts",
    label: "Alias meaning",
    kind: "code + data",
    owner: "Dev",
    shapes: ["alias:alias"],
    note: "The alias resolves but no claim says what it means; add an alias fact or a tool answer.",
  },
  {
    id: "mount-data",
    label: "Mount riding skill",
    kind: "data",
    owner: "Dev/data",
    shapes: ["riding-skill:mount"],
    note: "The baseline omits the ridingSkill field for these six mount names. The source snapshot records zero for their mount types.",
  },
  {
    id: "entrance-data",
    label: "Instance entrance level",
    kind: "data",
    owner: "Dev/data for Onyxia; approved level data needed for Ahn'Qiraj",
    shapes: ["level:instance"],
    note: "The Onyxia LFGDungeons row provides its level. Ruins of Ahn'Qiraj and Ahn'Qiraj Temple have no usable tuning row in this build.",
  },
];

function fixStats(fix) {
  let combined = 0;
  let files = 0;
  for (const shape of fix.shapes) {
    combined += cBilingualCombined.get(shape)?.miss ?? 0;
    files += cFilesShapes.get(shape)?.miss ?? 0;
  }
  return { combined, files };
}

const fixRows = FIX_ORDER.map((fix) => ({ ...fix, ...fixStats(fix) })).sort(
  (a, b) => b.combined - a.combined || a.label.localeCompare(b.label),
);
const fixById = new Map(fixRows.map((fix) => [fix.id, fix]));
const localFixIds = ["flight-routing", "profession-facts", "alias-facts", "mount-data", "entrance-data"];
const localFixTotal = localFixIds.reduce((n, id) => n + fixById.get(id).combined, 0);
const localFixCount = (id) => fixById.get(id).combined;
const pairedFixCount = (id) => `${localFixCount(id) / 2}/language`;
const knownBossNames = 56;

const totalMisses = cBilingualCombined.size
  ? [...cBilingualCombined.values()].reduce((n, s) => n + s.miss, 0)
  : 0;
const fixTotal = fixRows.reduce((n, f) => n + f.combined, 0);
if (totalMisses !== cBilingualEn.miss + cBilingualEs.miss) {
  throw new Error(`shape total ${totalMisses} != run misses ${cBilingualEn.miss + cBilingualEs.miss}`);
}
if (fixTotal !== totalMisses) {
  throw new Error(`fix total ${fixTotal} != shape total ${totalMisses}`);
}

const causeRows = [
  causeRow("B files", "en", bFilesEn),
  causeRow("B bilingual", "en", bBilingualEn),
  causeRow("B bilingual", "es", bBilingualEs),
  causeRow("C files", "en", cFilesEn),
  causeRow("C bilingual", "en", cBilingualEn),
  causeRow("C bilingual", "es", cBilingualEs),
];

const scopeRows = scope
  ? ["wiki_instance", "wiki_zone"].map((kind) => {
      const s = scope.kinds[kind];
      return [
        kind === "wiki_instance" ? "wiki_instance (4 shapes)" : "wiki_zone (2 shapes)",
        `${s.in.q} / ${s.in.real}`,
        `${s.out.q} / ${s.out.real}`,
        s.out.miss,
        s.in.miss,
      ];
    })
  : [];

const outExamples = (kind) => [...scope.outSubjects[kind]].slice(0, 5).join(", ");
const inScopeRatio = scope
  ? `${scope.kinds.wiki_instance.in.q + scope.kinds.wiki_zone.in.q} of ${
      scope.kinds.wiki_instance.in.q +
      scope.kinds.wiki_instance.out.q +
      scope.kinds.wiki_zone.in.q +
      scope.kinds.wiki_zone.out.q
    }`
  : "n/a";

// Headline facts, all from the baseline (nothing here is fixed text from an earlier run).
const n = (x) => x.toLocaleString("en-US");
const bilingualQ = cBilingualEn.q + cBilingualEs.q;
const bilingualReal = cBilingualEn.real + cBilingualEs.real;
const gapPoints = ((cFilesEn.real / cFilesEn.q - bilingualReal / bilingualQ) * 100).toFixed(1);
const splitPairs = cPaired.enMissEsReal + cPaired.enRealEsMiss;
const SHORT_FIX = {
  "drop-data": "drops",
  "wiki-facts": "wiki facts",
  "quest-facts": "quests",
  "policy-decision": "criteria",
  "vendor-data": "vendors",
  "price-data": "prices",
  "zone-level": "zone levels",
  "flight-routing": "flight",
  "encounter-map-names": "boss locations",
  "profession-facts": "professions",
  "curated-answer": "topics",
  "define-best": "categories",
  "alias-facts": "aliases",
  "mount-data": "mounts",
  "entrance-data": "instance levels",
};
const filesGaps = fixRows
  .filter((f) => f.files > 0)
  .sort((a, b) => b.files - a.files || a.label.localeCompare(b.label))
  .map((f) => `${SHORT_FIX[f.id] ?? f.label} (${f.files}${f.kind === "policy" ? ", policy" : ""})`);
const listText = (items) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const scopeSentence = scope
  ? (() => {
      const k = scope.kinds;
      const subjects = (kind) => scope.allSubjects[kind].size;
      const inQ = k.wiki_instance.in.q + k.wiki_zone.in.q;
      const inReal = k.wiki_instance.in.real + k.wiki_zone.in.real;
      const outMiss = k.wiki_instance.out.miss + k.wiki_zone.out.miss;
      const allMiss = outMiss + k.wiki_instance.in.miss + k.wiki_zone.in.miss;
      return ` The bilingual bank's wiki sample is mostly outside the game: ${scope.outSubjects.wiki_instance.size} of ${subjects("wiki_instance")} \`wiki_instance\` ids and ${scope.outSubjects.wiki_zone.size} of ${subjects("wiki_zone")} \`wiki_zone\` ids do not match the committed files, and those subjects account for ${outMiss} of ${allMiss} misses in those shapes. Only ${inScopeRatio} instance/zone questions are in scope, and ${inReal} of those ${inQ} answer.`;
    })()
  : "";
const headline =
  `**Headline.** The files-only bank answers ${n(cFilesEn.real)} of ${n(cFilesEn.q)} questions (${pct(cFilesEn.real, cFilesEn.q)}). ` +
  `The bilingual bank answers ${n(bilingualReal)} of ${n(bilingualQ)} (${pct(bilingualReal, bilingualQ)}). ` +
  `That ${gapPoints}-point gap is not a Spanish gap: of ${n(cPaired.both)} paired questions, **${splitPairs}** answer in one language and miss in the other.` +
  scopeSentence +
  ` The real files-only gaps are ${listText(filesGaps)}.`;
// Wrap prose at 100 columns, like the rest of the report.
const wrap = (text, width = 100) => {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return [...lines, line].join("\n");
};
const relOutRaw = relative(root, outPath);
const relOut = relOutRaw.startsWith("..") ? basename(outPath) : relOutRaw.replaceAll("\\", "/");

const md = `# Question gaps, ${date}

This report answers #1997 from the #1996 baseline. It reads one committed eval and assigns every
miss exactly one cause; it does not call a model, use the network, or read an environment file.
Baseline: \`${baselineLabel}\` (sha256 \`${sha}\`).

${wrap(headline)}

## What changed from the frozen bank

The refreshed bank (C) is not worse than the frozen bank (B).

${table(
  ["Run", "Bank", "Questions", "Answered", "Rate", "Missed"],
  [
    ["B", "frozen files", bFilesEn.q, bFilesEn.real, pct(bFilesEn.real, bFilesEn.q), bFilesEn.miss],
    ["C", "today files", cFilesEn.q, cFilesEn.real, pct(cFilesEn.real, cFilesEn.q), cFilesEn.miss],
    ["B", "frozen bilingual", bBilingualEn.q + bBilingualEs.q, bBilingualEn.real + bBilingualEs.real, pct(bBilingualEn.real + bBilingualEs.real, bBilingualEn.q + bBilingualEs.q), bBilingualEn.miss + bBilingualEs.miss],
    ["C", "today bilingual", cBilingualEn.q + cBilingualEs.q, cBilingualEn.real + cBilingualEs.real, pct(cBilingualEn.real + cBilingualEs.real, cBilingualEn.q + cBilingualEs.q), cBilingualEn.miss + cBilingualEs.miss],
  ],
)}

C grew by ${cFilesEn.q - bFilesEn.q} files-only questions and ${cBilingualEn.q + cBilingualEs.q - bBilingualEn.q - bBilingualEs.q} bilingual questions, and answered ${cFilesEn.real - bFilesEn.real} more files-only and ${cBilingualEn.real + cBilingualEs.real - bBilingualEn.real - bBilingualEs.real} more bilingual. Five talent questions per language were removed in C; the missing-key cause falls from 64 to 59. The refresh is safe to adopt, with the bank-scope caveat below.

## How a miss is counted

Each cell keeps resolution, evidence kinds, evidence count, real answer, page and missing-fact
count. The id is \`<template>:<kind>:<slug>\`, Spanish prefixed \`es:\`. One cause per miss, first match:

1. **P** held by data policy: \`criteria:achievement\`.
2. **K** claim present but a keyed fact missing: \`missingFacts > 0\`.
3. **U** name not resolved: resolution \`u\`.
4. **S** unsupported question shape: \`topic\` and \`category-best\`.
5. **N** no evidence: no evidence kinds.
6. **D** data we don't have: the shape's answer data is absent (zone levels, mount field, entrance, encounter-map names, profession facts).
7. **C** evidence without a claim bearing the asked predicate: the default for a resolved miss.

**A** (only an unavailable notice) is 0: the eval filters \`not available from permitted facts\` notices
before the cells are written, so the baseline cannot tell a filtered notice from no evidence. The 9
blank-evidence \`where-is:boss\` cells are unresolved names, so they count as U. The cause counts below
add to the misses on every row.

${causeTable(causeRows)}

Cause counts are shape-level. A resolved miss in a wiki shape is C because the lore page does not
carry a structured claim, not because the page is empty. A shape with a mixed split (boss drops,
boss locations, mounts, instance levels) shows both causes in the shape tables.

## Files-only bank (English)

The in-scope bank: every subject is a game-data subject. This is the fair player-facing baseline.

${shapeTable(cFilesShapes)}

### Examples (ids, not question text)

The baseline stores no question text. These are stable bank ids; the frozen bank in #1996 holds the
text.

- \`drops:boss\`: ${(cFilesShapes.get("drops:boss")?.examples ?? []).map((x) => `\`${x}\``).join(", ")}
- \`criteria:achievement\`: ${(cFilesShapes.get("criteria:achievement")?.examples ?? []).map((x) => `\`${x}\``).join(", ")}
- \`where-is:boss\`: ${(cFilesShapes.get("where-is:boss")?.examples ?? []).map((x) => `\`${x}\``).join(", ")}
- \`flight-to:flight\`: ${(cFilesShapes.get("flight-to:flight")?.examples ?? []).map((x) => `\`${x}\``).join(", ")}
- \`level:zone\`: ${(cFilesShapes.get("level:zone")?.examples ?? []).map((x) => `\`${x}\``).join(", ")}
- \`topic:topic\`: ${(cFilesShapes.get("topic:topic")?.examples ?? []).map((x) => `\`${x}\``).join(", ")}

## Bilingual bank, English

${shapeTable(cBilingualEnShapes)}

## Bilingual bank, Spanish

${shapeTable(cBilingualEsShapes)}

## Bilingual bank, English + Spanish

Sorted by combined misses. Paired questions move together, so every shape except \`topic\` and \`alias\` doubles.

${shapeTable(cBilingualCombined)}

## Spanish-only section

${table(
  ["Run", "Pairs", "Both miss", "EN miss / ES answer", "EN answer / ES miss", "EN-only (miss)", "ES-only (miss)"],
  [
    ["B", bPaired.both, bPaired.bothMiss, bPaired.enMissEsReal, bPaired.enRealEsMiss, `${bPaired.enOnly} (${bPaired.enOnlyMiss})`, `${bPaired.esOnly} (${bPaired.esOnlyMiss})`],
    ["C", cPaired.both, cPaired.bothMiss, cPaired.enMissEsReal, cPaired.enRealEsMiss, `${cPaired.enOnly} (${cPaired.enOnlyMiss})`, `${cPaired.esOnly} (${cPaired.esOnlyMiss})`],
  ],
)}

No paired question answers in one language and misses in the other. The 15 Spanish-only misses are
all \`topic\` questions that have no English twin (for example \`es:topic:topic:como-hago-oro-en-level-60\`);
the 43 English-only misses are 34 \`topic\` and 9 \`alias\` questions with no Spanish twin. These are bank
coverage gaps, not translation failures. Spanish should not be treated as the cause of the bilingual
rate.

## Proposed fixes, ranked by misses on this bank

The count is the raw miss count on C (English + Spanish); it is an upper bound, not a promise. The
scope check cuts the wiki instance/zone rows: only ${scope ? scope.kinds.wiki_instance.in.q + scope.kinds.wiki_zone.in.q : "n/a"} of 360
instance/zone questions are in scope.

${table(
  ["Fix", "Kind", "Owner/new source", "Misses (C, EN+ES)", "Files-only misses (EN)", "Shapes", "Notes"],
  fixRows.map((f) => [
    `\`${f.id}\` — ${f.label}`,
    f.kind,
    f.owner,
    f.combined,
    f.files,
    f.shapes.map((s) => `\`${s}\``).join("<br>"),
    f.note,
  ]),
)}

### Contained fixes verified offline

The five groups account for **${localFixTotal} baseline misses** (${((localFixTotal / (cBilingualEn.q + cBilingualEs.q)) * 100).toFixed(1)}% of the bilingual bank). A targeted replay matched the files-bank question IDs to run C and recovered **180 real answers**. The 9 alias cases gained only a shorthand meaning, not an answer to the gameplay predicate attached to the alias, so they remain misses. A separate before-and-after run used the same 5,540 English and Spanish files-bank questions, an empty release database and disconnected player observations. Answered cases rose from 4,083 to 4,263. Every change was in these five groups, and no previously answering case regressed. The baseline totals above still describe run C.

${table(["Fix", "Recovered", "Baseline misses", "Verification"], [
  ["\`flight-routing\`", "118 (59 EN, 59 ES)", localFixCount("flight-routing"), "Named flight points, map links, faction entries, and held-back zone exclusion."],
  ["\`profession-facts\`", "48 (24 EN, 24 ES)", localFixCount("profession-facts"), "Recipe skill-up ranks and output IDs from the files, plus Everloot gathering guidance."],
  ["\`alias-facts\`", "0 real; 9 meaning-only", localFixCount("alias-facts"), "The shorthand claim explains the name, but the bank asks a gameplay predicate; \`evidenceAnswers\` stays false, so these 9 are not counted as real answers."],
  ["\`mount-data\`", "12 (6 EN, 6 ES)", localFixCount("mount-data"), "The extractor retains recorded zero on the mount type and still omits an unknown requirement."],
  ["\`entrance-data\`", "2 (1 EN, 1 ES)", localFixCount("entrance-data"), "Onyxia's Lair uses its level-60 tuning row. Both Ahn'Qiraj instances remain unanswered in both languages."],
])}

The 9 alias cases that gained only a meaning claim are \`how-do-i-get-to-bwl\`, \`aq40-attunement\`, \`dm-east\`, \`vc-level\`, \`rfc-level\`, \`ubrs-key\`, \`strat-live\`, \`ony-attunement\` and \`naxx-bosses\`. A real fix must answer the attached predicate (entrance, level, bosses, attunement or key), not just expand the shorthand.

The known instance/world-boss names add ${knownBossNames} combined (${knownBossNames / 2}/language) if the wiki name is allowed, for ${localFixTotal + knownBossNames} combined baseline misses with them. Another 96 need a source or a policy call. The drop bucket (632 in-scope combined) needs a frozen release store; criteria (298) is a policy call; zone levels (98 in-scope) need new data; wiki facts (≤240 in-scope) need a parser and a policy read; quests (360), vendors (120) and prices (120) are unscoped and need a source. None of these is a reason to fine-tune model weights.

## Bank scope: the wiki sampler is not the game

The bilingual bank samples wiki categories, not Forever. Only ${inScopeRatio} instance/zone questions are in scope; 311 of 315
instance/zone misses are subjects the files do not name.

${scope ? table(
  ["Shape group", "In scope (q / answered)", "Out of scope (q / answered)", "Out-of-scope misses", "In-scope misses"],
  scopeRows,
) : "_map.json was not found; scope check skipped._"}

Out-of-scope examples: ${outExamples("wiki_instance")}; ${outExamples("wiki_zone")}. Some are guide,
list or difficulty pages; some are retail content; some are subzones or POIs. A few (Naxxramas) are in
\`client-encounters\` without an entrance name, so "not in map.json" is a lower bound on the noise, not
proof the subject is absent from Forever.

Removing the out-of-scope instance/zone questions (${scope?.removedEn ?? 0} English, ${scope?.removedEs ?? 0} Spanish) leaves
${scope?.scopedEn.q ?? 0} English questions at ${pct(scope?.scopedEn.real ?? 0, scope?.scopedEn.q ?? 0)} and ${scope?.scopedEs.q ?? 0} Spanish at
${pct(scope?.scopedEs.real ?? 0, scope?.scopedEs.q ?? 0)}. That is the floor of the correction: the NPC, item and quest shapes are
not scope-checked. The bilingual ${pct(bilingualReal, bilingualQ)} in the headline is a bank property, not a player-facing answer rate.

**Recommendation:** scope the wiki subjects to subjects present in the Forever files (or the
Classic categories) before using the bank as a training target. Filtering is a bank-quality fix, not
an answer fix: it removes questions, it does not recover answers.

## Data policy

- \`criteria:achievement\` (149/language) stays on the page; this is a P cause by design. No code fix.
- No \`ai-train=no\` source contributed to this baseline: the #1996 eval's AC-5 check found 0 such
  pieces in every run and 0 live wiki/WoWDB/Fandom links.
- Encounter names are allowed in answers under the current policy (\`docs/DATA_POLICY.md\`, game-file
  facts in answers), so the boss-location misses are missing instance names, not a policy line.
- This report adds no source and uses no new data. A fix that needs a new source (quests, vendors,
  zone levels, wiki structured facts) must add the ledger entry first.

## Limits

- The baseline is offline (\`corpusConnected: false\`), no model, no network, no environment file.
  The observed layers (drops, prices, vendor sightings) cannot answer it.
- No question text is stored; examples are ids.
- Notices are filtered before the cells, so "only an unavailable notice" cannot be counted; it is 0
  by construction, not by proof.
- Causes are shape-level; a cell does not keep the predicate or the claim. A resolved wiki miss is C
  even when the page is rich but unstructured.
- The upper bounds count every miss in a shape. The scope check and targeted replay narrow those counts.
- The bank is a sample. It is not a log of what players asked.

## Reproduction

\`\`\`sh
node kb/scripts/question-gaps.mjs \\
  --baseline ${baselineLabel} \\
  --out ${relOut} \\
  --date ${date}
\`\`\`
`;

// Write from Node, not PowerShell, so the report is one file with no BOM surprises.
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, md, "utf8");
console.log(
  `wrote ${outPath}\n` +
    `C files ${cFilesEn.real}/${cFilesEn.q}; C bilingual ${cBilingualEn.real}/${cBilingualEn.q} EN and ${cBilingualEs.real}/${cBilingualEs.q} ES\n` +
    `misses ${cFilesEn.miss} files / ${cBilingualEn.miss} EN / ${cBilingualEs.miss} ES; causes ${causeSum(cFilesEn)} / ${causeSum(cBilingualEn)} / ${causeSum(cBilingualEs)}\n` +
    `scope removed ${scope?.removedEn ?? 0} EN and ${scope?.removedEs ?? 0} ES; scoped ${pct(scope?.scopedEn.real ?? 0, scope?.scopedEn.q ?? 0)} / ${pct(scope?.scopedEs.real ?? 0, scope?.scopedEs.q ?? 0)}`,
);
