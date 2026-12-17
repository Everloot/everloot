import { describe, expect, test, vi } from "vitest";
import { BEST_STALE_DAYS, MEANING_LINE, NOT_YET_LINE } from "@kb/best-intent";
import { emptyMarket, foldMarket } from "@kb/market";
import type { Taxonomy } from "@kb/item-taxonomy";
import { bestAnswer, type BestSources } from "./best-answer";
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
    expect(reply!.text).toMatch(/Horde on Testmoor:\n1\. Test Dagger A: .* \(scan 2026-10-20\)\n2\. Test Dagger C: /);
    expect(reply!.text).toContain("3 installs agree");
  });

  test("best value ranks by item level per gold at market value", async () => {
    const reply = await bestAnswer("best value daggers on Testmoor for Horde", null, sources());
    expect(reply!.text).toMatch(/1\. Test Dagger [AC]: item level \d+ for .* item levels per gold/);
    expect(reply!.text).toContain("From the game files · unconfirmed");
  });

  test("a scan older than the stale cut-off is said, never shown as a price", async () => {
    const old = state(3, "2026-10-10");
    const reply = await bestAnswer("cheapest daggers on Testmoor", null, sources({ market: async () => old }));
    expect(reply!.text).not.toMatch(/\d+g|\d+s \d+c/);
    expect(reply!.text).toMatch(/stale|missing data/);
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

  test("not a best question: no answer", async () => {
    expect(await bestAnswer("what drops in Testmoor Keep?", null, sources())).toBeNull();
    expect(await bestAnswer("what's the best price for Linen Cloth on Testmoor?", null, sources())).toBeNull();
  });
});

describe("bestReply in the browser", () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const signal = new AbortController().signal;

  test("sends a best question to the route with the character's realm", async () => {
    const send = vi.fn(async () => ok({ text: "x", model: null, sources: [], pages: [], steps: [] }));
    await bestReply("cheapest daggers on the AH", [], { characterRealm: REALM, signal, send: send as never });
    const url = new URL((send.mock.calls[0] as unknown as [string])[0], "https://example.test");
    expect(url.pathname).toBe("/api/chat/best");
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
    expect(url.searchParams.get("realm")).toBe("Testmoor");
  });

  test("a 404 from the route is no answer, so the next handler runs", async () => {
    const send = vi.fn(async () => new Response("{}", { status: 404 }));
    expect(await bestReply("best addon", [], { signal, send: send as never })).toBeNull();
  });
});
