import { describe, expect, test, vi } from "vitest";
import { BEST_STALE_DAYS, MEANING_LINE, NOT_YET_LINE } from "@kb/best-intent";
import { emptyMarket, foldMarket } from "@kb/market";
import type { Taxonomy } from "@kb/item-taxonomy";
import { bestAnswer, listedName, type BestSources } from "./best-answer";
import { bestReply } from "./best-question";
import { STALE_DAYS } from "./market-question";
import type { ChatStep } from "./agent";

// Made-up items, realm and scans: no real names, levels or prices.
const T: Taxonomy = {
  classes: [{ id: 2, name: "Weapon", label: "Weapons", slug: "weapons", items: 3 }],
  subclasses: [{ classId: 2, id: 15, name: "Daggers", slug: "daggers", items: 3 }],
  items: [[1001, 2, 15, 13, 2], [1002, 2, 15, 13, 2], [1003, 2, 15, 13, 3]],
};
const NAMES: Record<number, string> = { 1001: "Test Dagger A", 1003: "Test Dagger C" };
const NOW = new Date("2026-10-20T12:00:00Z");
const REALM = "Testmoor";

/** Three installs scan the Horde house; 1002 has no name the list may show, so it is never listed or priced. */
function state(reporters = 3, day = "2026-10-20") {
  const scans = Array.from({ length: reporters }, (_, i) => ({
    kind: "auction_snapshot", faction: "Horde", installId: `install-${i}`, eventId: `e:${i}`, capturedAt: `${day}T10:00:00Z`, realm: REALM,
    scanId: `s-${i}`, part: 1, parts: 1, reporter: String(i + 1).padStart(16, "0"),
    items: [[1001, 10, 100, 10000, 10010], [1002, 10, 100, 500, 510], [1003, 10, 100, 20000, 20010]],
  }));
  return foldMarket(emptyMarket(), scans, NOW);
}

/**
 * Lens's mixed days: an older day only one trusted install scanned (public on the site through Everloot's own
 * installs, at 2,000c) and a newer day three reporters agree on (10,000c). The blended site value was 6,138c labelled
 * "3 installs agree"; the answer must read the three-reporter day only.
 */
function mixedDays() {
  const scan = (installId: string, day: string, reporter: string, price: number, n: number) => ({
    kind: "auction_snapshot", faction: "Horde", installId, eventId: `e:${installId}:${day}`, capturedAt: `${day}T10:00:00Z`, realm: REALM,
    scanId: `s-${installId}-${day}`, part: 1, parts: 1, reporter, items: [[1001, 10, n, price, price + 10], [1003, 10, n, 20000, 20010]],
  });
  const trusted = foldMarket(emptyMarket(), [scan("trusted-0", "2026-10-18", "t".padStart(16, "0"), 2000, 100)], NOW, {}, undefined, new Set(["trusted-0"]));
  return foldMarket(trusted, [0, 1, 2].map((i) => scan(`install-${i}`, "2026-10-20", String(i + 1).padStart(16, "0"), 10000, 100)), NOW);
}

function sources(extra: Partial<BestSources> = {}): BestSources {
  return {
    build: "1.60.1.71346",
    taxonomy: T,
    names: async () => (id) => NAMES[id] ?? null,
    levels: async (ids) => new Map(ids.map((id) => [id, ({ 1001: 20, 1002: 30, 1003: 40 } as Record<number, number>)[id]!])),
    market: async () => state(),
    now: () => NOW,
    ...extra,
  };
}

describe("the chat's best answer from the stores", () => {
  test("the stale cut-off is the market chat's", () => {
    expect(BEST_STALE_DAYS).toBe(STALE_DAYS);
  });

  test("highest item level lists only items the name rule shows, with the build and the unconfirmed label", async () => {
    const reply = await bestAnswer("highest item level daggers", null, sources());
    expect(reply!.text.split("\n")[0]).toBe(MEANING_LINE.en.level);
    expect(reply!.text).toContain("1. Test Dagger C (item level 40)");
    expect(reply!.text).not.toContain("1002");
    expect(reply!.text).toContain("From the game files · unconfirmed · client build 1.60.1.71346");
    expect(JSON.parse(reply!.steps[0]!.input)).toMatchObject({ kind: "answer", meaning: "level" });
  });

  test("cheapest reads the realm's houses from player scans, with the scan date", async () => {
    const reply = await bestAnswer("cheapest daggers on the AH on Testmoor", null, sources());
    expect(reply!.text.split("\n")[0]).toBe(MEANING_LINE.en.cheapest);
    expect(reply!.text).toMatch(/Horde on Testmoor:\n1\. Test Dagger A: .* \(scan 2026-10-20, 3 installs\)\n2\. Test Dagger C: /);
    expect(reply!.text).toContain("3 or more installs agree on");
  });

  test("best value ranks by item level per gold at the newest solid day's median", async () => {
    const reply = await bestAnswer("best value daggers on Testmoor for Horde", null, sources());
    expect(reply!.text).toMatch(/1\. Test Dagger [AC]: item level \d+ for .* item levels per gold/);
    expect(reply!.text).toContain("From the game files · unconfirmed");
    expect(reply!.text).toContain("Median of the newest solid day");
    expect(reply!.text).not.toMatch(/market value/i);
  });

  test("a scan older than the stale cut-off is said, never shown as a price", async () => {
    const old = state(3, "2026-10-10");
    const reply = await bestAnswer("cheapest daggers on Testmoor", null, sources({ market: async () => old }));
    expect(reply!.text).not.toMatch(/\d+g|\d+s \d+c/);
    expect(reply!.text).toMatch(/stale|missing data/);
  });

  test("mixed days: cheapest and value read the three-install day only, with its date and support", async () => {
    const market = async () => mixedDays();
    const cheapest = (await bestAnswer("cheapest daggers on Testmoor", null, sources({ market })))!;
    expect(cheapest.text).toContain("1. Test Dagger A: 1g 0s 10c (scan 2026-10-20, 3 installs)");
    expect(cheapest.text).not.toMatch(/61s 38c|20s 0c|2026-10-18/);
    const value = (await bestAnswer("best value daggers on Testmoor", null, sources({ market })))!;
    expect(value.text).toContain("Test Dagger A: item level 20 for 1g 0s 10c");
    expect(value.text).not.toMatch(/61s 38c|2026-10-18/);
  });

  test("a day only a trusted install made public is not a price for the answer", async () => {
    const scan = { kind: "auction_snapshot", faction: "Horde", installId: "trusted-0", eventId: "e:t", capturedAt: "2026-10-20T10:00:00Z", realm: REALM, scanId: "s-t", part: 1, parts: 1, reporter: "t".padStart(16, "0"), items: [[1001, 10, 100, 2000, 2010]] };
    const market = async () => foldMarket(emptyMarket(), [scan], NOW, {}, undefined, new Set(["trusted-0"]));
    const reply = (await bestAnswer("cheapest daggers on Testmoor", null, sources({ market })))!;
    expect(reply.text).not.toContain("Test Dagger A:");
    expect(reply.text).not.toMatch(/20s \d+c/);
  });

  test("fewer than three installs is not a public price", async () => {
    const reply = await bestAnswer("cheapest daggers on Testmoor", null, sources({ market: async () => state(2) }));
    expect(reply!.text).not.toMatch(/Test Dagger A: /);
  });

  test("no market, no realm and an unknown realm are said plainly", async () => {
    expect((await bestAnswer("cheapest daggers on Testmoor", null, sources({ market: async () => null })))!.text).toContain("unrecorded, not zero");
    expect((await bestAnswer("cheapest daggers on the AH", null, sources()))!.text).toContain("Which realm?");
    expect((await bestAnswer("cheapest daggers on Nowhere Keep", null, sources()))!.text).toContain('Unknown realm "Nowhere Keep"');
  });

  test("the character's realm fills a missing realm", async () => {
    const reply = await bestAnswer("cheapest daggers on the AH", REALM, sources());
    expect(reply!.text).toContain("Horde on Testmoor:");
  });

  test("class and build questions get the honest not-yet line, in Spanish too", async () => {
    expect((await bestAnswer("best daggers for a rogue", null, sources()))!.text).toContain(NOT_YET_LINE.en.class);
    expect((await bestAnswer("¿cuáles son las mejores dagas para pícaro?", null, sources()))?.text ?? "").not.toContain("Test Dagger");
    expect((await bestAnswer("mejores armas para guerrero", null, sources()))!.text).toContain(NOT_YET_LINE.es.class);
  });

  test("an unclear best asks once, never picks a meaning", async () => {
    const reply = await bestAnswer("what's the best dagger?", null, sources());
    expect(reply!.text).toMatch(/^"Best" can mean a few things/);
    expect(reply!.text).not.toContain("Test Dagger");
  });

  test("not a best question: no answer, and no names, levels or prices are read", async () => {
    const names = vi.fn(async () => (id: number) => NAMES[id] ?? null);
    const market = vi.fn(async () => state());
    expect(await bestAnswer("what drops in Testmoor Keep?", null, sources({ names, market }))).toBeNull();
    expect(await bestAnswer("what's the best price for Linen Cloth on Testmoor?", null, sources({ names, market }))).toBeNull();
    expect(names).not.toHaveBeenCalled();
    expect(market).not.toHaveBeenCalled();
  });

  test("the names are the list's default view: no unnamed item, no development leftover", () => {
    const name = listedName({ name: (id) => `Item ${id}`, leftovers: new Set([1003]), unnamed: new Set([1002]) });
    expect([1001, 1002, 1003].map(name)).toEqual(["Item 1001", null, null]);
  });

  test("a development leftover is never listed or priced", async () => {
    const names = async () => listedName({ name: (id) => NAMES[id], leftovers: new Set([1003]), unnamed: new Set([1002]) });
    const level = (await bestAnswer("highest item level daggers", null, sources({ names })))!;
    const cheapest = (await bestAnswer("cheapest daggers on Testmoor", null, sources({ names })))!;
    for (const r of [level, cheapest]) expect(r.text).not.toContain("Test Dagger C");
    expect(level.text).toContain("1. Test Dagger A (item level 20)");
  });
});

describe("bestReply in the browser", () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const signal = new AbortController().signal;

  test("sends a best question to the route with the character's realm", async () => {
    const send = vi.fn(async () => ok({ text: "x", model: null, sources: [], pages: [], steps: [] }));
    await bestReply("cheapest daggers on the AH", [], { characterRealm: REALM, signal, send: send as never });
    const url = new URL((send.mock.calls[0] as unknown as [string])[0], "https://example.test");
    expect(url.pathname).toBe("/chat/best");
    expect(url.searchParams.get("q")).toBe("cheapest daggers on the AH");
    expect(url.searchParams.get("realm")).toBe(REALM);
  });

  test("leaves what sells best and other questions alone, without a request", async () => {
    const send = vi.fn();
    expect(await bestReply("what sells best on Testmoor?", [], { signal, send: send as never })).toBeNull();
    expect(await bestReply("where is Testmoor Keep?", [], { signal, send: send as never })).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  test("a realm typed after the ask finishes the asked question", async () => {
    const send = vi.fn(async () => ok({ text: "x", model: null, sources: [], pages: [], steps: [] }));
    const previous: ChatStep[] = [{ tool: "best_intent", input: JSON.stringify({ kind: "ask-realm", meaning: "cheapest", q: "cheapest daggers on the AH" }), chars: 1 }];
    await bestReply("Testmoor", previous, { signal, send: send as never });
    const url = new URL((send.mock.calls[0] as unknown as [string])[0], "https://example.test");
    expect(url.searchParams.get("q")).toBe("cheapest daggers on the AH");
    expect(url.searchParams.get("answer")).toBe("Testmoor");
  });

  test("a new question after \"Which realm?\" is a question, not a realm", async () => {
    const send = vi.fn();
    const previous: ChatStep[] = [{ tool: "best_intent", input: JSON.stringify({ kind: "ask-realm", meaning: "cheapest", q: "cheapest daggers on the AH" }), chars: 1 }];
    for (const q of ["where is Goldshire", "what drops in Testmoor Keep", "dónde está Goldshire", "how do I get to Testmoor"]) {
      expect(await bestReply(q, previous, { signal, send: send as never })).toBeNull();
    }
    expect(send).not.toHaveBeenCalled();
  });

  test("client and server together: a realm typed after an unknown realm replaces it", async () => {
    // The browser sends to a stand-in for GET /chat/best that runs the same answer the route runs.
    const route = vi.fn(async (url: string) => {
      const p = new URL(url, "https://example.test").searchParams;
      const reply = await bestAnswer(p.get("q")!, p.get("realm"), sources(), p.get("answer"));
      return reply ? ok(reply) : new Response("{}", { status: 404 });
    });
    const first = (await bestReply("cheapest daggers on Typorealm", [], { signal, send: route as never }))!;
    expect(first.text).toContain('Unknown realm "Typorealm"');
    const second = (await bestReply("Testmoor", first.steps, { signal, send: route as never }))!;
    expect(second.text).toContain("Horde on Testmoor:\n1. Test Dagger A");
    const url = new URL((route.mock.calls[1] as unknown as [string])[0], "https://example.test");
    expect(url.searchParams.get("q")).toBe("cheapest daggers on Typorealm");
    expect(url.searchParams.get("answer")).toBe("Testmoor");
    // And after "Which realm?": the typed realm finishes it; a new question does not.
    const ask = (await bestReply("cheapest daggers on the AH", [], { signal, send: route as never }))!;
    expect(ask.text).toContain("Which realm?");
    expect((await bestReply("Testmoor", ask.steps, { signal, send: route as never }))!.text).toContain("Horde on Testmoor:");
    expect(await bestReply("where is Goldshire", ask.steps, { signal, send: route as never })).toBeNull();
  });

  test("a 404 from the route is no answer, so the next handler runs", async () => {
    const send = vi.fn(async () => new Response("{}", { status: 404 }));
    expect(await bestReply("best addon", [], { signal, send: send as never })).toBeNull();
  });
});
