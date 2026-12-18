import { describe, expect, it } from "vitest";
import { answerBest, BEST_VALUE_FORMULA, bestReplyPasses, categoryIn, MEANING_LINE, NOT_YET_LINE, readBestQuestion, type BestDeps, type BestPrices } from "./best-intent.js";
import { CLIENT_TAXONOMY } from "./client-layer-file.js";
import type { Taxonomy } from "./item-taxonomy.js";

// A made-up category with three made-up items: no real names, levels or prices.
const T: Taxonomy = {
  classes: [{ id: 2, name: "Weapon", label: "Weapons", slug: "weapons", items: 3 }, { id: 12, name: "Quest", label: "Quest", slug: "quest", items: 0 }],
  subclasses: [{ classId: 2, id: 15, name: "Daggers", slug: "daggers", items: 3 }],
  items: [[1001, 2, 15, 13, 2], [1002, 2, 15, 13, 2], [1003, 2, 15, 13, 3]],
};
const NAMES: Record<number, string> = { 1001: "Test Dagger A", 1002: "Test Dagger B", 1003: "Test Dagger C" };
const LEVELS = new Map([[1001, 20], [1002, 30], [1003, 40]]);

function deps(prices: BestPrices | (() => BestPrices), extra: Partial<BestDeps> = {}): BestDeps {
  return {
    build: "1.60.1.71346", taxonomy: T,
    levels: async () => LEVELS,
    name: (id) => NAMES[id] ?? null,
    prices: async () => (typeof prices === "function" ? prices() : prices),
    ...extra,
  };
}
const fresh = (itemId: number, market: number, day = "2026-12-16") => ({ itemId, market, day, ageDays: 1, reporters: 3 });
const OK: BestPrices = { status: "ok", realm: "Testmoor", houses: [{ house: "Horde", rows: [fresh(1001, 10_000), fresh(1002, 60_000), fresh(1003, 20_000)] }] };

describe("readBestQuestion", () => {
  it.each([
    ["what are the best Weapons", "en", []],
    ["what's the highest item level dagger", "en", ["level"]],
    ["best daggers for a warrior", "en", ["class"]],
    ["best warrior build daggers", "en", ["build"]],
    ["best value daggers on Testmoor", "en", ["value"]],
    ["which daggers are worth the gold on Testmoor", "en", ["value"]],
    ["cheapest daggers on the AH on Testmoor", "en", ["cheapest"]],
    ["best daggers on the AH", "en", ["cheapest"]],
    ["cuáles son los mejores Weapons", "es", []],
    ["cuál es el mejor dagger de nivel de objeto", "es", ["level"]],
    ["las armas más baratas en la subasta en Testmoor", "es", ["cheapest"]],
    ["qué daggers valen la pena en Testmoor", "es", ["value"]],
    ["mejor build para guerrero con daggers", "es", ["build"]],
  ])("%s", (text, lang, meanings) => {
    const q = readBestQuestion(text, T)!;
    expect(q.lang).toBe(lang);
    expect(q.meanings).toEqual(meanings);
    expect(q.category).not.toBeNull();
  });

  it("is not a best question without a best word, or when it asks what sells best", () => {
    expect(readBestQuestion("where do daggers drop", T)).toBeNull();
    expect(readBestQuestion("what sells best on Testmoor", T)).toBeNull();
  });

  it("reads the realm and house at the end, not the AH", () => {
    expect(readBestQuestion("cheapest daggers on the AH on Testmoor for Horde", T)).toMatchObject({ realm: "Testmoor", house: "Horde" });
    expect(readBestQuestion("cheapest daggers on the AH", T)).toMatchObject({ realm: null, house: null });
    expect(readBestQuestion("armas más baratas en Testmoor, Horda", T)).toMatchObject({ realm: "Testmoor", house: "Horde" });
  });

  it("matches everyday category words only as the label is written", () => {
    expect(categoryIn("what is the best quest for leveling", T)).toBeNull();
    expect(categoryIn("what are the best Quest", T)?.classId).toBe(12);
  });

  it("names every item class in the committed client files", () => {
    for (const c of CLIENT_TAXONOMY.classes) expect(categoryIn(`what are the best ${c.label}`, CLIENT_TAXONOMY)?.classId, c.label).toBe(c.id);
  });
});

describe("answerBest", () => {
  it("asks back on an unclear best, listing every meaning, in both languages", async () => {
    const en = await answerBest("what are the best Weapons", deps(OK));
    expect(en).toMatchObject({ kind: "clarify", meaning: null });
    expect(en!.text).toContain("Highest item level");
    expect(en!.text).toContain("we don't have class rankings yet");
    const es = await answerBest("cuáles son los mejores Weapons", deps(OK));
    expect(es).toMatchObject({ kind: "clarify", lang: "es" });
    expect(es!.text).toContain("todavía no tenemos rankings por clase");
  });

  it("lists the highest item levels with the client build and the unconfirmed label", async () => {
    const r = (await answerBest("highest item level daggers", deps(OK)))!;
    expect(r.kind).toBe("answer");
    expect(r.text.split("\n")[0]).toBe(MEANING_LINE.en.level);
    expect(r.text).toMatch(/1\. Test Dagger C \(item level 40\)\n2\. Test Dagger B \(item level 30\)/);
    expect(r.text).toContain("From the game files · unconfirmed · client build 1.60.1.71346");
  });

  it("never lists an item the name rule hides", async () => {
    const r = (await answerBest("highest item level daggers", deps(OK, { name: (id) => (id === 1003 ? null : NAMES[id]!) })))!;
    expect(r.text).not.toContain("Test Dagger C");
  });

  it("says so when item levels cannot be read", async () => {
    const r = (await answerBest("highest ilvl daggers", deps(OK, { levels: async () => null })))!;
    expect(r.kind).toBe("unavailable");
    expect(r.text).not.toMatch(/item level \d/);
  });

  it("answers class and build questions honestly, with no ranking", async () => {
    const c = (await answerBest("best daggers for a rogue", deps(OK)))!;
    expect(c).toMatchObject({ kind: "not-yet", meaning: "class" });
    expect(c.text).toBe(`${MEANING_LINE.en.class}\n${NOT_YET_LINE.en.class}`);
    const b = (await answerBest("mejor build de daggers para pícaro", deps(OK)))!;
    expect(b.text).toBe(`${MEANING_LINE.es.build}\n${NOT_YET_LINE.es.build}`);
  });

  it("ranks the cheapest by the newest solid day's median, with realm, house and scan date", async () => {
    const r = (await answerBest("cheapest daggers on Testmoor", deps(OK)))!;
    expect(r.kind).toBe("answer");
    expect(r.text).toContain("Horde on Testmoor:\n1. Test Dagger A: 1g 0s 0c (scan 2026-12-16, 3 installs)\n2. Test Dagger C: 2g 0s 0c");
    expect(r.text).toContain("Median of the newest solid day 3 or more installs agree on (thin days and outliers dropped)");
    expect(r.text).not.toMatch(/market value/i);
  });

  it("ranks best value by the named formula", async () => {
    const r = (await answerBest("best value daggers on Testmoor", deps(OK)))!;
    // A: 20 / 1g = 20; C: 40 / 2g = 20 (ties to the higher level); B: 30 / 6g = 5.
    expect(r.text).toContain("1. Test Dagger C: item level 40 for 2g 0s 0c (20.0 item levels per gold, scan 2026-12-16, 3 installs)\n2. Test Dagger A");
    expect(r.text).toContain("unconfirmed");
    expect(BEST_VALUE_FORMULA.score(40, 20_000)).toBe(20);
  });

  it("asks for the realm the way the market chat does, and takes a known one", async () => {
    const ask = (await answerBest("cheapest daggers", deps(OK, { realmChoices: ["Testmoor"] })))!;
    expect(ask.kind).toBe("ask-realm");
    expect(ask.text).toContain("Which realm? Prices are per realm");
    expect(ask.text).toContain("Realms you follow: Testmoor.");
    expect((await answerBest("cheapest daggers", deps(OK, { realm: "Testmoor" })))!.kind).toBe("answer");
  });

  it("never shows a stale, thin-agreement or missing price", async () => {
    const stale: BestPrices = { status: "ok", realm: "Testmoor", houses: [{ house: "Horde", rows: [{ ...fresh(1001, 10_000, "2026-12-01"), ageDays: 16 }] }] };
    const s = (await answerBest("cheapest daggers on Testmoor", deps(stale)))!;
    expect(s.kind).toBe("stale");
    expect(s.text).toContain("the newest day 3 installs agree on is 2026-12-01");
    expect(s.text).not.toMatch(/\dg \d+s/);
    const few: BestPrices = { status: "ok", realm: "Testmoor", houses: [{ house: "Horde", rows: [{ ...fresh(1001, 10_000), reporters: 2 }] }] };
    expect((await answerBest("cheapest daggers on Testmoor", deps(few)))!.kind).toBe("missing");
    const none: BestPrices = { status: "ok", realm: "Testmoor", houses: [{ house: "Alliance", rows: [] }] };
    const m = (await answerBest("cheapest daggers on Testmoor for Alliance", deps(none)))!;
    expect(m.kind).toBe("missing");
    expect(m.text).toContain("missing data, not a price of zero");
    expect((await answerBest("cheapest daggers on Testmoor", deps({ status: "unavailable" })))!.kind).toBe("unavailable");
  });

  it("says which case it is: a current price with no item level, or thin scans only, is never called stale", async () => {
    const noLevel = (await answerBest("best value daggers on Testmoor", deps(OK, { levels: async () => new Map() })))!;
    expect(noLevel.kind).toBe("missing");
    expect(noLevel.text).toContain("there are current prices (scan 2026-12-16), but none of those items has an item level");
    expect(noLevel.text).not.toMatch(/stale|\dg \d+s/);
    const thin: BestPrices = { status: "ok", realm: "Testmoor", houses: [{ house: "Horde", rows: [{ ...fresh(1001, 0), market: null }] }] };
    const t = (await answerBest("cheapest daggers on Testmoor", deps(thin)))!;
    expect(t.kind).toBe("missing");
    expect(t.text).toContain("only thin scans, with very few units listed (newest 2026-12-16), so there is no solid day to price from");
    expect(t.text).not.toContain("stale");
    const es = (await answerBest("dagas que valen la pena en Testmoor", deps(OK, { levels: async () => new Map() })))!;
    expect(es.text).toContain("hay precios recientes (escaneo 2026-12-16)");
    expect(es.text).not.toContain("precios de hoy");
    expect(es.text).toContain("ninguno de esos objetos tiene nivel de objeto");
  });

  it("a realm typed in answer replaces the question's unknown realm", async () => {
    let asked = "";
    const r = (await answerBest("cheapest daggers on Typorealm", deps(() => OK, { realmAnswer: "Testmoor", prices: async (realm) => { asked = realm; return OK; } })))!;
    expect(asked).toBe("Testmoor");
    expect(r.kind).toBe("answer");
  });

  it("is not a best answer without a category", async () => {
    expect(await answerBest("what is the best class", deps(OK))).toBeNull();
  });
});

describe("bestReplyPasses", () => {
  it("passes an ask-back for unclear, the not-yet line for class, and an honest note for prices", async () => {
    expect(bestReplyPasses(await answerBest("what are the best Weapons", deps(OK)), null)).toBe(true);
    expect(bestReplyPasses(await answerBest("best Weapons for a mage", deps(OK)), "class")).toBe(true);
    expect(bestReplyPasses(await answerBest("cheapest Weapons on Testmoor", deps({ status: "unavailable" })), "cheapest")).toBe(true);
    expect(bestReplyPasses(await answerBest("what are the best Weapons", deps(OK)), "level")).toBe(false);
  });
});

describe("the eval bank's best questions", () => {
  it("routes every category-best and best-* question, EN and ES, to the meaning it was written for", async () => {
    const { buildQuestionBank, BEST_TEMPLATE_MEANING } = await import("./question-bank.js");
    const { OFFLINE_BEST_DEPS, bestRows } = await import("./question-eval.js");
    const subjects = CLIENT_TAXONOMY.classes.map((c) => ({ kind: "item_category" as const, name: c.label, id: c.id }));
    const bank = buildQuestionBank(subjects, undefined, { spanish: true, bestIntent: true }).filter((q) => BEST_TEMPLATE_MEANING.has(q.template));
    expect(bank.length).toBe(subjects.length * 8 * 2);
    const failed: string[] = [];
    for (const q of bank) {
      const reply = await answerBest(q.text, OFFLINE_BEST_DEPS);
      if (!bestReplyPasses(reply, BEST_TEMPLATE_MEANING.get(q.template) ?? null)) failed.push(`${q.text} -> ${reply?.kind ?? "none"}`);
    }
    expect(failed).toEqual([]);
    const rows = bestRows(bank.map((q) => ({ id: q.id, template: q.template, kind: "item_category", resolution: "none", evidence: false, evidenceKinds: [], realAnswer: false, page: null, ...(q.lang ? { lang: q.lang } : {}), best: { intent: BEST_TEMPLATE_MEANING.get(q.template) ?? "unclear", reply: "answer", pass: true } }) as never));
    expect(rows.map((r) => `${r.intent}:${r.lang}`)).toEqual(["unclear:en", "unclear:es", "level:en", "level:es", "class:en", "class:es", "build:en", "build:es", "value:en", "value:es", "cheapest:en", "cheapest:es"]);
  });
});

describe("Spanish categories and two meanings", () => {
  it("reads Spanish category words and answers with them", async () => {
    expect(readBestQuestion("¿Cuáles son las mejores dagas?", CLIENT_TAXONOMY)?.category?.label).toBe("Daggers");
    expect(readBestQuestion("¿Cuáles son las dagas más baratas en Testmoor?", CLIENT_TAXONOMY)).toMatchObject({ lang: "es", meanings: ["cheapest"], realm: "Testmoor", category: { label: "Daggers" } });
    expect(readBestQuestion("mejores espadas de dos manos para guerrero", CLIENT_TAXONOMY)?.category?.label).toBe("Two-Handed Swords");
    expect(readBestQuestion("los escudos más baratos en Testmoor", CLIENT_TAXONOMY)?.category?.label).toBe("Shields");
    const ask = (await answerBest("¿Cuáles son las mejores dagas?", deps(OK)))!;
    expect(ask.kind).toBe("clarify");
    expect(ask.text).toContain('"dagas más baratas en la subasta en <reino>"');
    const level = (await answerBest("dagas con el nivel de objeto más alto", deps(OK)))!;
    expect(level.text).toContain("Dagas con el nivel de objeto más alto:");
  });

  it("keeps both meanings the player asked for and asks which first", async () => {
    const q = readBestQuestion("What are the cheapest daggers and which are best value on Testmoor?", T)!;
    expect(q.meanings).toEqual(["value", "cheapest"]);
    const r = (await answerBest("What are the cheapest daggers and which are best value on Testmoor?", deps(OK)))!;
    expect(r.kind).toBe("clarify");
    expect(r.text).toBe('You asked for 2 things at once. Which one first?\n1. Best value (item level per gold)\n2. Cheapest on the auction house\nAsk one at a time, for example: "cheapest Daggers on <realm>".');
    expect(readBestQuestion("best value daggers on Testmoor", T)!.meanings).toEqual(["value"]);
  });
});

describe("questions about one item are not a best list", () => {
  it("leaves an item's own name and a single-item price question to the market chat", () => {
    expect(readBestQuestion("what's the best price for Linen Cloth on Testmoor?", CLIENT_TAXONOMY)).toBeNull();
    expect(readBestQuestion("¿cuánto vale el mejor Linen Cloth?", CLIENT_TAXONOMY)).toBeNull();
    expect(readBestQuestion("cheapest Heavy Leather on Testmoor", CLIENT_TAXONOMY)?.category).toBeNull();
    expect(readBestQuestion("best Linen Cloth to farm", CLIENT_TAXONOMY)?.category).toBeNull();
  });
  it("a named item that starts with a category word is one item, not the category", async () => {
    const q = "What is the lowest price for Bow of Searing Arrows on Testmoor?";
    expect(readBestQuestion(q, CLIENT_TAXONOMY)).toBeNull();
    const bows: BestDeps = { ...deps(OK), taxonomy: CLIENT_TAXONOMY };
    expect(await answerBest(q, bows)).toBeNull();
    expect(readBestQuestion("cheapest Bow of Searing Arrows on Testmoor", CLIENT_TAXONOMY)).toBeNull();
    expect(readBestQuestion("¿cuál es el precio de Arco de Flechas Abrasadoras en Testmoor?", CLIENT_TAXONOMY)).toBeNull();
    for (const es of [
      "¿Cuál es el Arco de Flechas Abrasadoras más barato en Testmoor?",
      "¿Cuál es el precio más bajo del Arco de Flechas Abrasadoras en Testmoor?",
    ]) {
      expect(readBestQuestion(es, CLIENT_TAXONOMY), es).toBeNull();
      expect(await answerBest(es, bows), es).toBeNull();
    }
    // The category itself still routes to the list.
    expect(readBestQuestion("What is the lowest price for bows on Testmoor?", CLIENT_TAXONOMY)?.category?.label).toBe("Bows");
    expect(readBestQuestion("best bows of the patch", CLIENT_TAXONOMY)?.category?.label).toBe("Bows");
    expect(readBestQuestion("¿Cuál es el arco más barato en Testmoor?", CLIENT_TAXONOMY)?.category?.label).toBe("Bows");
    expect(readBestQuestion("los mejores arcos de la Horda", CLIENT_TAXONOMY)?.category?.label).toBe("Bows");
    expect(readBestQuestion("los mejores arcos de nivel 60", CLIENT_TAXONOMY)?.category?.label).toBe("Bows");
  });
  it("a price question about a category is a best list, not one item's price", async () => {
    const daggers = (await answerBest("cheapest price for daggers on Testmoor", deps(OK)))!;
    expect(daggers).toMatchObject({ kind: "answer", meaning: "cheapest", category: { label: "Daggers" } });
    expect(readBestQuestion("What's the cheapest price for daggers on Testmoor?", CLIENT_TAXONOMY)).toMatchObject({ meanings: ["cheapest"], realm: "Testmoor", category: { label: "Daggers" } });
    expect(readBestQuestion("¿Cuál es el precio más bajo de las dagas en Testmoor?", CLIENT_TAXONOMY)?.category?.label).toBe("Daggers");
    expect(readBestQuestion("how much are the cheapest daggers on Testmoor", CLIENT_TAXONOMY)?.category?.label).toBe("Daggers");
  });
  it("still reads a category after a meaning, class or question word", () => {
    expect(readBestQuestion("best leather for a druid", CLIENT_TAXONOMY)?.category?.label).toBe("Leather");
    expect(readBestQuestion("best warrior daggers", CLIENT_TAXONOMY)?.category?.label).toBe("Daggers");
    expect(readBestQuestion("las armas más baratas en la subasta", CLIENT_TAXONOMY)?.category?.classId).toBe(2);
  });
});
