/**
 * On-demand agreement check (#2070): how closely Everloot's prices or crafting margins for one realm and house agree
 * with AH Ledger's, as scores only.
 *
 *   npx tsx scripts/market-compare.ts <market rollup file> <realm> <Alliance|Horde|Neutral> --feature prices|crafting
 *     [--profession <name>] [--out <file>]
 *
 * Our side comes from a local market rollup file (MarketState JSON) through the site's own readers: realmMarket for
 * prices, marketPrices + quotesFromPriceRows + professionRanking for crafting. AH Ledger's side is read live, only
 * when AHLEDGER_API_KEY is set; without it the script says so and makes no request. Requests go one at a time, at most
 * MAX_ITEMS items per tooltip call and at most 60 calls a minute. Nothing AH Ledger answers is written, cached or
 * logged: each answer is reduced to the score in memory, and the output is one JSON line per run with only
 * OUTPUT_KEYS, our realm's name included. No schedule runs this; it reads no storage and only adds lines to the --out
 * file, when given.
 */
import { appendFile, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { AuctionHouse } from "@everloot/protocol";
import { marketPrices, realmMarket, type MarketState } from "@kb/market";
import { marginAgreement, passes, priceAgreement, type CompareFeature, type MarginReference, type MarginScore, type MarginSide, type PriceScore } from "@kb/market-compare";
import { AHLEDGER_API, MAX_ITEMS, ahledgerMarket, craftingMargins, isAhledgerProfession, tooltipPrices } from "../src/lib/ahledger";
import { professionRanking, quotesFromPriceRows, utcToday } from "../src/lib/crafting-profit";
import { CLIENT_PROFESSIONS, recipeItemIds } from "../src/lib/professions";
import { realmRegion, realmRuleset } from "../src/lib/realms";

/**
 * The only keys an output line may carry: where, what and when, and the scores. `realm` is our realm, kept on every
 * line, scored or skipped: several of our realms can share one provider market, and their lines must stay apart.
 */
export const OUTPUT_KEYS = ["realm", "market", "house", "feature", "date", "itemsCompared", "medianGap", "signAgreement", "pass", "reason"] as const;
export type OutputLine = Partial<Record<(typeof OUTPUT_KEYS)[number], string | number | boolean | null>>;

/** At most 60 calls a minute: one call starts no sooner than this after the last one started. */
export const CALL_SPACING_MS = 1000;
const HOUSES: readonly AuctionHouse[] = ["Alliance", "Horde", "Neutral"];

export interface CompareArgs { rollup: string; realm: string; house: AuctionHouse; feature: CompareFeature; profession?: string; out?: string }

export function parseArgs(argv: readonly string[]): CompareArgs | { error: string } {
  const plain: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) return { error: `${a} needs a value` };
      flags[a.slice(2)] = value;
      i += 1;
    } else plain.push(a);
  }
  const unknown = Object.keys(flags).find((k) => !["feature", "profession", "out"].includes(k));
  if (unknown) return { error: `unknown option --${unknown}` };
  const [rollup, realm, houseRaw] = plain;
  if (plain.length !== 3 || !rollup || !realm?.trim() || !houseRaw) return { error: "expected <market rollup file> <realm> <house>" };
  const house = HOUSES.find((h) => h.toLowerCase() === houseRaw.toLowerCase());
  if (!house) return { error: "house must be Alliance, Horde or Neutral" };
  const feature = flags.feature;
  if (feature !== "prices" && feature !== "crafting") return { error: "--feature must be prices or crafting" };
  if (flags.profession !== undefined && feature !== "crafting") return { error: "--profession applies to --feature crafting only" };
  return { rollup, realm: realm.trim(), house, feature, ...(flags.profession ? { profession: flags.profession } : {}), ...(flags.out ? { out: flags.out } : {}) };
}

export interface CompareDeps {
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  readFile: (path: string) => Promise<string>;
  /** Writes the output lines: added to the end of the --out file (one run per realm builds one file), or standard output. */
  write: (text: string, out?: string) => Promise<void>;
  /** Messages for the person running it; never an AH Ledger answer. */
  say: (message: string) => void;
  sleep: (ms: number) => Promise<void>;
  clock: () => number;
}

/** The rollup file as a MarketState, or null when it is not one. */
export function readRollup(text: string): MarketState | null {
  try {
    const state = JSON.parse(text) as MarketState;
    return state?.version === 3 && state.realms && typeof state.realms === "object" ? state : null;
  } catch {
    return null;
  }
}

/** One call at a time, each starting at least CALL_SPACING_MS after the previous one. */
function pacedFetch(deps: CompareDeps, key: string) {
  let last = -Infinity;
  let chain: Promise<unknown> = Promise.resolve();
  return (path: string): Promise<unknown> => {
    const call = chain.then(async () => {
      const wait = last + CALL_SPACING_MS - deps.clock();
      if (wait > 0) await deps.sleep(wait);
      last = deps.clock();
      const res = await deps.fetch(`${AHLEDGER_API}/v1/${path}`, {
        cache: "no-store",
        headers: { Accept: "application/json", "User-Agent": "Everloot (https://everloot.app)", Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(15_000),
      });
      // The status only: an answer's body is never repeated.
      if (!res.ok) throw new Error(`AH Ledger answered ${res.status}${res.status === 429 ? " (busy); try again later" : ""}`);
      return res.json() as Promise<unknown>;
    });
    chain = call.catch(() => undefined);
    return call;
  };
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

function line(base: { realm: string; market: string | null; house: AuctionHouse; feature: CompareFeature; date: string }, score: PriceScore | MarginScore): OutputLine {
  if ("reason" in score) return { ...base, itemsCompared: 0, reason: score.reason, pass: false };
  return { ...base, itemsCompared: score.itemsCompared, ...("signAgreement" in score ? { signAgreement: round(score.signAgreement) } : {}), medianGap: round(score.medianGap), pass: passes(base.feature, score) };
}

async function priceScore(state: MarketState, args: CompareArgs, now: Date, ask: (path: string) => Promise<unknown>, market: string): Promise<PriceScore> {
  const ours = new Map<number, number>();
  for (const v of realmMarket(state, args.realm, now, args.house)) if (v.market !== null) ours.set(v.itemId, v.market);
  const ids = [...ours.keys()];
  const theirs = new Map<number, number>();
  for (let i = 0; i < ids.length; i += MAX_ITEMS) {
    const batch = ids.slice(i, i + MAX_ITEMS);
    for (const p of tooltipPrices(await ask(`tooltip/${market}?items=${batch.join(",")}`))) if (p.median !== null) theirs.set(p.itemId, p.median);
  }
  return priceAgreement(ours, theirs);
}

async function craftScore(state: MarketState, args: CompareArgs, now: Date, ask: (path: string) => Promise<unknown>, market: string): Promise<MarginScore | { error: string }> {
  const wanted = args.profession?.toLowerCase();
  const professions = CLIENT_PROFESSIONS.filter((p) => isAhledgerProfession(p.name) && (!wanted || p.name.toLowerCase() === wanted));
  if (!professions.length) return { error: `no profession named "${args.profession}" has crafting margins to compare` };
  const ours = new Map<number, MarginSide>();
  const theirs = new Map<number, MarginReference>();
  const today = utcToday(now);
  for (const p of professions) {
    const ids = recipeItemIds(p.recipes);
    const rows = marketPrices(state, args.realm, now, ids.length, args.house, ids, true).items;
    for (const r of professionRanking(p.recipes, quotesFromPriceRows(rows), { house: args.house, today, name: (id) => `Spell ${id}` }).rows) {
      if (r.profit !== null) ours.set(r.id, { profit: r.profit });
    }
    for (const r of craftingMargins(await ask(`crafting/${market}?profession=${encodeURIComponent(p.name)}`))) {
      if (r.margin !== null && r.netValue !== null) theirs.set(r.spellId, { profit: r.margin, price: r.netValue });
    }
  }
  return marginAgreement(ours, theirs);
}

/** One run: 0 with a line written, 1 on a failure, 2 when no key is set (no request made). */
export async function runCompare(args: CompareArgs, deps: CompareDeps): Promise<number> {
  const now = new Date(deps.clock());
  const date = utcToday(now);
  let text: string;
  try { text = await deps.readFile(args.rollup); } catch { deps.say(`Could not read the market rollup file ${args.rollup}.`); return 1; }
  const state = readRollup(text);
  if (!state) { deps.say("The market rollup file is not a market rollup (MarketState version 3)."); return 1; }

  const emit = async (out: OutputLine) => { await deps.write(`${JSON.stringify(out)}\n`, args.out); return 0; };
  const skip = (reason: string) => emit({ realm: args.realm, market: null, house: args.house, feature: args.feature, date, itemsCompared: 0, reason, pass: false });
  if (args.house === "Neutral") return skip("the Neutral house has no AH Ledger market");
  const region = realmRegion(args.realm);
  if (!region) return skip("the realm's region is unknown");
  const market = ahledgerMarket(realmRuleset(args.realm), args.house === "Alliance" ? "alliance" : "horde", region);
  if (!market) return skip("the realm's ruleset has no AH Ledger market");

  const key = deps.env.AHLEDGER_API_KEY?.trim();
  if (!key) { deps.say("AHLEDGER_API_KEY is not set, so nothing was compared and no request was made."); return 2; }
  const ask = pacedFetch(deps, key);
  try {
    const score = args.feature === "prices" ? await priceScore(state, args, now, ask, market) : await craftScore(state, args, now, ask, market);
    if ("error" in score) { deps.say(score.error); return 1; }
    return await emit(line({ realm: args.realm, market, house: args.house, feature: args.feature, date }, score));
  } catch (e) {
    deps.say(e instanceof Error && e.message.startsWith("AH Ledger answered") ? e.message : "AH Ledger could not be read; nothing was compared.");
    return 1;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(`market-compare: ${args.error}`);
    process.exitCode = 1;
    return;
  }
  process.exitCode = await runCompare(args, {
    env: process.env,
    fetch,
    readFile: (path) => readFile(path, "utf8"),
    write: async (text, out) => { if (out) await appendFile(out, text); else process.stdout.write(text); },
    say: (message) => console.error(`market-compare: ${message}`),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    clock: Date.now,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
