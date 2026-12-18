/**
 * The question eval: runs the question bank through the lookups the MCP tools and the chat use (`getByName`,
 * `search`, `answerSources`) with no model in the loop, and reports what resolves, what comes back with
 * evidence, and what does not. The report is the demand signal for the next data wave and the regression
 * check for retrieval changes (docs/design/specs/2026-10-27-question-bank-design.md).
 */
import { answerSources, evidenceAnswers, type AnswerSourcesFacts, type EvidenceKind } from "./answer-sources.js";
import { answerBest, bestReplyPasses, type BestDeps, type BestMeaning, type BestReplyKind } from "./best-intent.js";
import { CLIENT_LAYER, CLIENT_TAXONOMY } from "./client-layer-file.js";
import type { FilesIndex } from "./files-evidence.js";
import { BEST_TEMPLATE_MEANING, type Question, type SubjectKind } from "./question-bank.js";
import { sameTitle } from "./name-aliases.js";
import type { ReleaseSource } from "./release-db.js";
import { getByName, search, searchSomeWords } from "./search.js";

/** How the subject's name met a record: by its exact title, through search on the question, or not at all. */
export type Resolution = "exact" | "search" | "none" | "n/a";

export interface QuestionResult {
  id: string;
  template: string;
  kind: SubjectKind;
  resolution: Resolution;
  /** How many pieces of evidence answer_sources returned, and of which kinds. */
  evidence: number;
  evidenceKinds: EvidenceKind[];
  /** At least one claim answers the predicate; keyed questions must also carry every keyed fact. */
  realAnswer: boolean;
  /** True when at least one piece points at an everloot.app page. */
  page: boolean;
  /** For a question with an answer key: the key's facts that no piece of evidence carries. Empty means all are there. */
  missingFacts?: string[];
  /** Set for a question asked in Spanish. */
  lang?: "es";
  /**
   * A "best" question (#2060): the meaning it was written for ("unclear" for a plain "best"), what the best router
   * answered, and whether that passes: the ask-back for unclear, the honest not-yet line for class and build, the
   * meaning line plus data or an honest unavailable, stale, missing or ask-realm note for level, value and cheapest.
   */
  best?: { intent: BestMeaning | "unclear"; reply: BestReplyKind | "none"; pass: boolean };
}

/**
 * What the offline eval can read for a "best" answer: the committed client taxonomy and build, and nothing else.
 * Item levels live in the private store and prices in the market, so those read as unavailable here: the eval
 * scores that the meaning is read and the answer is honest, not the live lists.
 */
export const OFFLINE_BEST_DEPS: BestDeps = {
  build: CLIENT_LAYER.build.version,
  taxonomy: CLIENT_TAXONOMY,
  levels: async () => null,
  name: () => null,
  prices: async () => ({ status: "unavailable" }),
};

async function scoreBest(q: Question, deps: BestDeps): Promise<QuestionResult["best"]> {
  if (!BEST_TEMPLATE_MEANING.has(q.template)) return undefined;
  const expected = BEST_TEMPLATE_MEANING.get(q.template) ?? null;
  const reply = await answerBest(q.text, deps);
  return { intent: expected ?? "unclear", reply: reply?.kind ?? "none", pass: bestReplyPasses(reply, expected) };
}

export interface EvalRow { label: string; questions: number; exact: number; search: number; none: number; withEvidence: number; withObserved: number; withFiles: number; withLore: number; withRealAnswer: number; withPage: number; withKey: number; keyFound: number }

export interface EvalReport {
  schema: "everloot.question-eval/1";
  release: string;
  /** How many pieces each question asked answer_sources for: 8 by default, 3 is what in-game /ask asks for. */
  limit?: number;
  corpusConnected: boolean;
  dataAsOf: string | null;
  ranAt: string;
  totals: EvalRow;
  byTemplate: EvalRow[];
  byKind: EvalRow[];
  /** English and Spanish side by side; one row when the bank is English only. */
  byLanguage: EvalRow[];
  /** The subjects that did not resolve, per kind, the first few names each: the gap list a wave should close. */
  unresolved: { kind: SubjectKind; count: number; names: string[] }[];
  /** Questions that came back with no evidence at all, the first few per template. */
  noEvidence: { template: string; count: number; texts: string[] }[];
  /** Questions with an answer key whose evidence lacks some of its facts, the first few per template with what was missing. */
  keyMissing: { template: string; count: number; examples: { text: string; missing: string[] }[] }[];
  results: QuestionResult[];
}

/** The same title with or without its article: "The Barrens" asked, "Barrens" on the page. */
const sameName = sameTitle;

/**
 * The subject's name resolved exactly, or a search on the question text returns a record carrying that name.
 * An alias is scored on its text alone: the question is whether "MC" leads to Molten Core, not whether Molten
 * Core has a page.
 */
export async function resolve(db: ReleaseSource, q: Question): Promise<Resolution> {
  if (!q.expects.resolve) return "n/a";
  if (q.template !== "alias" && (await getByName(db, q.subject.name)).length > 0) return "exact";
  // The same two steps search_knowledge takes: pages with every asked word, else pages with some of them.
  const hits = await search(db, q.text, 5);
  return (hits.length ? hits : await searchSomeWords(db, q.text, 5)).some((h) => sameName(h.name, q.subject.name)) ? "search" : "none";
}

/** Typographic apostrophes and quotes as the plain ones the game files use: a model writes "Zul’Farrak". */
const plainQuotes = (s: string) => s.replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"');

/**
 * A fact as a whole word or number in the text, any case, curly or straight apostrophes: "75" is not found in "175".
 * A word fact may take a plural ending ("Druids" carries "Druid"); a number may not.
 */
export function carries(text: string, fact: string): boolean {
  const plain = plainQuotes(fact);
  const escaped = plain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const plural = /\p{L}$/u.test(plain) ? "(?:e?s)?" : "";
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}${plural}(?![\\p{L}\\p{N}])`, "iu").test(plainQuotes(text));
}

export async function evaluateQuestion(db: ReleaseSource, q: Question, facts: AnswerSourcesFacts | null, dataAsOf: string | null, files: FilesIndex | null = null, limit = 8, bestDeps: BestDeps = OFFLINE_BEST_DEPS): Promise<QuestionResult> {
  const result = await answerSources(db, { question: q.text, limit }, facts, dataAsOf, files);
  const evidence = result.evidence.filter((e) => !/not available from permitted facts/i.test(e.claim));
  const answering = evidence.filter((e) => evidenceAnswers(q.text, e));
  const kinds = [...new Set(evidence.map((e) => e.kind))];
  const said = answering.map((e) => e.claim).join("\n");
  const missingFacts = q.answer?.facts.filter((f) => !carries(said, f));
  const best = await scoreBest(q, bestDeps);
  return {
    id: q.id, template: q.template, kind: q.subject.kind,
    resolution: await resolve(db, q),
    evidence: evidence.length, evidenceKinds: kinds,
    realAnswer: answering.length > 0 && (!missingFacts || missingFacts.length === 0),
    page: result.evidence.some((e) => Boolean(e.url)),
    ...(missingFacts ? { missingFacts } : {}),
    ...(q.lang ? { lang: q.lang } : {}),
    ...(best ? { best } : {}),
  };
}

/** A template's row label: a Spanish question gets its own row beside the English one. */
const templateLabel = (r: QuestionResult) => (r.lang ? `${r.template} (${r.lang})` : r.template);

function fold(label: string, rows: readonly QuestionResult[]): EvalRow {
  return {
    label, questions: rows.length,
    exact: rows.filter((r) => r.resolution === "exact").length,
    search: rows.filter((r) => r.resolution === "search").length,
    none: rows.filter((r) => r.resolution === "none").length,
    withEvidence: rows.filter((r) => r.evidence > 0).length,
    withObserved: rows.filter((r) => r.evidenceKinds.includes("observed")).length,
    withFiles: rows.filter((r) => r.evidenceKinds.includes("files")).length,
    withLore: rows.filter((r) => r.evidenceKinds.includes("lore")).length,
    withRealAnswer: rows.filter((r) => r.realAnswer).length,
    withPage: rows.filter((r) => r.page).length,
    withKey: rows.filter((r) => r.missingFacts).length,
    keyFound: rows.filter((r) => r.missingFacts?.length === 0).length,
  };
}

function groupBy<K extends string>(rows: readonly QuestionResult[], key: (r: QuestionResult) => K): Map<K, QuestionResult[]> {
  const out = new Map<K, QuestionResult[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
}

export async function evaluateBank(
  db: ReleaseSource, bank: readonly Question[], facts: AnswerSourcesFacts | null,
  meta: { release: string; dataAsOf: string | null; ranAt?: string; sampleNames?: number; files?: FilesIndex | null; limit?: number },
): Promise<EvalReport> {
  const results: QuestionResult[] = [];
  for (const q of bank) results.push(await evaluateQuestion(db, q, facts, meta.dataAsOf, meta.files ?? null, meta.limit));
  const byId = new Map(bank.map((q) => [q.id, q]));
  const sample = meta.sampleNames ?? 12;
  const unresolved = [...groupBy(results.filter((r) => r.resolution === "none"), (r) => r.kind)]
    .map(([kind, rows]) => ({ kind, count: new Set(rows.map((r) => byId.get(r.id)!.subject.name)).size, names: [...new Set(rows.map((r) => byId.get(r.id)!.subject.name))].slice(0, sample) }))
    .sort((a, b) => b.count - a.count);
  const noEvidence = [...groupBy(results.filter((r) => r.evidence === 0), templateLabel)]
    .map(([template, rows]) => ({ template, count: rows.length, texts: rows.slice(0, sample).map((r) => byId.get(r.id)!.text) }))
    .sort((a, b) => b.count - a.count);
  const keyMissing = [...groupBy(results.filter((r) => r.missingFacts?.length), templateLabel)]
    .map(([template, rows]) => ({ template, count: rows.length, examples: rows.slice(0, sample).map((r) => ({ text: byId.get(r.id)!.text, missing: r.missingFacts! })) }))
    .sort((a, b) => b.count - a.count);
  return {
    schema: "everloot.question-eval/1",
    release: meta.release, ...(meta.limit !== undefined ? { limit: meta.limit } : {}), corpusConnected: facts !== null, dataAsOf: meta.dataAsOf, ranAt: meta.ranAt ?? new Date().toISOString(),
    totals: fold("all", results),
    byTemplate: [...groupBy(results, templateLabel)].map(([t, rows]) => fold(t, rows)),
    byKind: [...groupBy(results, (r) => r.kind)].map(([k, rows]) => fold(k, rows)),
    byLanguage: [...groupBy(results, (r) => r.lang ?? "en")].map(([l, rows]) => fold(l, rows)),
    unresolved, noEvidence, keyMissing, results,
  };
}

/** Per meaning and language: how many "best" questions the router handled honestly, and how many with a list. */
export function bestRows(results: readonly QuestionResult[]): { intent: string; lang: string; questions: number; pass: number; withList: number; replies: Record<string, number> }[] {
  const rows = new Map<string, { intent: string; lang: string; questions: number; pass: number; withList: number; replies: Record<string, number> }>();
  for (const r of results) {
    if (!r.best) continue;
    const key = `${r.best.intent}|${r.lang ?? "en"}`;
    const row = rows.get(key) ?? { intent: r.best.intent, lang: r.lang ?? "en", questions: 0, pass: 0, withList: 0, replies: {} };
    row.questions++;
    if (r.best.pass) row.pass++;
    if (r.best.reply === "answer") row.withList++;
    row.replies[r.best.reply] = (row.replies[r.best.reply] ?? 0) + 1;
    rows.set(key, row);
  }
  const order = ["unclear", "level", "class", "build", "value", "cheapest"];
  return [...rows.values()].sort((a, b) => order.indexOf(a.intent) - order.indexOf(b.intent) || a.lang.localeCompare(b.lang));
}

function bestSection(results: readonly QuestionResult[]): string[] {
  const rows = bestRows(results);
  if (!rows.length) return [];
  return [
    "## \"Best\" questions by meaning",
    "",
    "Scored by the best router (#2060) with what this offline eval can read: the client taxonomy and build, no item levels and no market, so level, value and cheapest pass on an honest note, not a list. Real answer above is unchanged.",
    "",
    "| meaning | language | questions | handled | with a list | replies |",
    "|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.intent} | ${r.lang} | ${r.questions} | ${r.pass} | ${r.withList} | ${Object.entries(r.replies).map(([k, n]) => `${k} ${n}`).join(", ")} |`),
    "",
  ];
}

const pct = (n: number, of: number) => (of === 0 ? "–" : `${Math.round((100 * n) / of)}%`);
const rowLine = (r: EvalRow) => {
  const resolvable = r.exact + r.search + r.none; // the rows that expected a resolution
  return `| ${r.label} | ${r.questions} | ${pct(r.exact, resolvable)} | ${pct(r.search, resolvable)} | ${pct(r.none, resolvable)} | ${pct(r.withEvidence, r.questions)} | ${pct(r.withObserved, r.questions)} | ${pct(r.withFiles, r.questions)} | ${pct(r.withLore, r.questions)} | ${pct(r.withRealAnswer, r.questions)} | ${pct(r.withPage, r.questions)} | ${pct(r.keyFound, r.withKey)} |`;
};

/** The report as the markdown the eval commits: totals, per template, per kind, then the gap lists. */
export function formatEvalReport(report: EvalReport): string {
  const head = "| | questions | exact | by search | unresolved | with evidence | with observed | with files | with lore | real answer | with page | answer in evidence |\n|---|---|---|---|---|---|---|---|---|---|---|---|";
  const lines = [
    `# Question eval, ${report.ranAt.slice(0, 10)}`,
    "",
    `Release \`${report.release}\`${report.limit !== undefined ? `, answer_sources limit ${report.limit}` : ""}. Player observations ${report.corpusConnected ? `connected (data as of ${report.dataAsOf ?? "unrecorded"})` : "not connected: the observed layer is unrecorded, not empty"}.`,
    "Resolution: the subject's name met a record exactly, or through search on the question, or not at all. Evidence: what `answer_sources` returned; \"with files\" counts the game files' own facts (ids and facts, unconfirmed). Percentages of resolution are over the questions that expect one. \"Answer in evidence\": of the questions with an answer key (the facts the game-data files say a correct answer carries), how many got evidence carrying every one of them.",
    "Observed, files and lore are separate retrieval coverage rates, not correctness scores. Real answer counts only claims carrying the requested predicate (and all key facts when keyed). Archive lore cannot establish Forever gameplay. Limitation statements, subject-only matches and source titles earn no answer credit. Unrecognized question shapes conservatively earn no real-answer credit. Cross-tool cases describe follow-up paths; this offline retrieval eval does not execute those tools or test their agreement.",
    "",
    "## Totals",
    "",
    head, rowLine(report.totals),
    "",
    ...(report.byLanguage.length > 1 ? ["## By language", "", head, ...report.byLanguage.map(rowLine), ""] : []),
    "## By template",
    "",
    head, ...report.byTemplate.map(rowLine),
    "",
    "## By subject kind",
    "",
    head, ...report.byKind.map(rowLine),
    "",
    "## Unresolved subjects (the gap list)",
    "",
    ...(report.unresolved.length ? report.unresolved.map((u) => `- **${u.kind}** (${u.count}): ${u.names.join(", ")}${u.count > u.names.length ? ", …" : ""}`) : ["- none"]),
    "",
    "## Questions with no evidence",
    "",
    ...(report.noEvidence.length ? report.noEvidence.map((n) => `- **${n.template}** (${n.count}): ${n.texts.map((t) => `"${t}"`).join(", ")}${n.count > n.texts.length ? ", …" : ""}`) : ["- none"]),
    "",
    "## Answers missing from the evidence",
    "",
    ...(report.keyMissing.length ? report.keyMissing.map((k) => `- **${k.template}** (${k.count}): ${k.examples.map((e) => `"${e.text}" lacks ${e.missing.join(", ")}`).join("; ")}${k.count > k.examples.length ? "; …" : ""}`) : ["- none"]),
    "",
    ...bestSection(report.results),
  ];
  return lines.join("\n");
}
