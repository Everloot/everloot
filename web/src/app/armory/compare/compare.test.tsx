import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { armoryCharacter, PROVEN } from "@/lib/armory.fixture";
import { createMemoryArmoryStore, type ArmoryStore, type MemoryArmoryStore } from "@/lib/armory-store";
import { createMemoryPlayerStore, type PlayerStore } from "@/lib/player-store";
import { compareHref, compareSide } from "./sides";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  usePathname: () => "/armory/compare", useRouter: () => ({ push: () => {} }), useSearchParams: () => new URLSearchParams(),
}));

const holder = vi.hoisted(() => ({ store: null as ArmoryStore | null }));
vi.mock("@/lib/armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/armory-store")>()), armoryStore: () => holder.store }));
const sightings = vi.hoisted(() => ({ store: null as PlayerStore | null }));
vi.mock("@/lib/player-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/player-store")>()), playerStore: () => sightings.store }));

const VELKARA = "eu/velkara-duskmantle";
const TORVIN = "us/torvin-ashbrook";
let mem: MemoryArmoryStore;
beforeEach(() => {
  sightings.store = createMemoryPlayerStore();
  mem = createMemoryArmoryStore(() => new Date("2026-11-10T00:00:00Z"));
  mem.putCharacter(armoryCharacter({
    ...PROVEN,
    details: {
      revision: 1,
      talents: { asOf: "2026-11-09T10:00:00.000Z", trees: [{ name: "Beast Mastery", points: 21, talents: [] }, { name: "Marksmanship", points: 30, talents: [] }, { name: "Survival", points: 0, talents: [] }] },
      achievements: { asOf: "2026-11-09T10:00:00.000Z", rows: [{ id: 6, name: "Level 10", completedAt: "2026-10-01T00:00:00.000Z" }] },
      quests: { asOf: "2026-11-09T10:00:00.000Z", completed: [1, 2, 3] },
    },
  }));
  mem.putCharacter(armoryCharacter({
    region: "us", slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, itemLevel: 12, gearScore: null, honorableKills: 5,
    equipment: [
      { slot: "HEAD", itemId: 12640, name: "Lionheart Helm", level: 63, quality: "EPIC", inventoryType: "HEAD" },
      { slot: "MAIN_HAND", itemId: 19019, name: "Thunderfury", level: 80, quality: "LEGENDARY", inventoryType: "WEAPON" },
      { slot: "CHEST", itemId: 11726, name: "Savage Gladiator Chain", level: 63, quality: "EPIC", inventoryType: "CHEST" },
    ],
  }));
  holder.store = mem;
  vi.stubEnv("EVERLOOT_ARMORY", "1");
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

const page = async (search: Record<string, string>) =>
  renderToStaticMarkup(await (await import("./page")).default({ searchParams: Promise.resolve(search) }));
const meta = async (search: Record<string, string>) => (await import("./page")).generateMetadata({ searchParams: Promise.resolve(search) });

test("a side is region/slug: valid ones parse, anything else does not", () => {
  expect(compareSide("eu/velkara-duskmantle")).toEqual({ region: "eu", slug: "velkara-duskmantle" });
  expect(compareSide("us/%C3%A9lodie-br%C3%BAn")).toEqual({ region: "us", slug: "élodie-brún" });
  for (const bad of [undefined, "", "kr/x", "eu", "eu/", "eu/Upper-Case", "eu/a/b"]) expect(compareSide(bad), String(bad)).toBeNull();
  expect(compareHref({ region: "eu", slug: "velkara-duskmantle" }, { region: "us", slug: "torvin-ashbrook" })).toBe("/armory/compare?a=eu%2Fvelkara-duskmantle&b=us%2Ftorvin-ashbrook");
  expect(compareHref({ region: "eu", slug: "velkara-duskmantle" })).toBe("/armory/compare?a=eu%2Fvelkara-duskmantle");
});

test("two stored characters render side by side: names, every slot in pairs, the facts and the spec split", async () => {
  const out = await page({ a: VELKARA, b: TORVIN });
  expect(out).toContain("Velkara Duskmantle");
  expect(out).toContain("Torvin Ashbrook");
  expect(out).toContain('href="/armory/eu/velkara-duskmantle"');
  expect(out).toContain('href="/armory/us/torvin-ashbrook"');
  // Every slot is one pair, in the game's order.
  expect(out.match(/data-compare-slot=/g)).toHaveLength(17);
  expect(out).not.toMatch(/data-compare-slot="(?:SHIRT|TABARD)"/);
  expect(out.indexOf('data-compare-slot="HEAD"')).toBeLessThan(out.indexOf('data-compare-slot="MAIN_HAND"'));
  expect(out).toContain("Giantstalker");
  expect(out).toContain("Lionheart Helm");
  // The facts side by side; a number the read did not bring says so, never 0.
  expect(out).toMatch(/Item level(?:<[^>]*>)*\s*7(?:<[^>]*>)*\s*12</);
  expect(out).toMatch(/Gear Score(?:<[^>]*>)*\s*8(?:<[^>]*>)*\s*Not read/);
  expect(out).toMatch(/Quests completed(?:<[^>]*>)*\s*3(?:<[^>]*>)*\s*Not read/);
  expect(out).toMatch(/Achievements(?:<[^>]*>)*\s*1(?:<[^>]*>)*\s*Not read/);
  // The spec split in the trees' own order.
  expect(out).toContain("21 / 30 / 0");
  expect(out).toContain("Beast Mastery");
});

test("item level deltas: B against A per slot, green when higher, red when lower, none when a side is empty", async () => {
  const out = await page({ a: VELKARA, b: TORVIN });
  const slot = (key: string) => {
    const at = out.indexOf(`data-compare-slot="${key}"`);
    const next = out.indexOf("data-compare-slot=", at + 1);
    return out.slice(at, next === -1 ? undefined : next);
  };
  // Head: 66 against 63, Torvin is 3 lower.
  expect(slot("HEAD")).toMatch(/data-delta="-3"[^>]*class="[^"]*text-danger/);
  expect(slot("HEAD")).toContain("−3");
  // Main hand: 69 against 80, Torvin is 11 higher.
  expect(slot("MAIN_HAND")).toMatch(/data-delta="11"[^>]*class="[^"]*text-accent/);
  expect(slot("MAIN_HAND")).toContain("+11");
  // Chest: only Torvin wears one, so there is no number to compare.
  expect(slot("CHEST")).not.toContain("data-delta");
  expect(slot("FEET")).not.toContain("data-delta");
  // The same level is even, in neither colour.
  mem.putCharacter(armoryCharacter({ region: "us", slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook" }));
  const even = await page({ a: VELKARA, b: TORVIN });
  expect(even).toMatch(/data-delta="0"[^>]*class="[^"]*text-muted/);
});

test("a side stored with no item levels compares on the game files' levels, each marked, and its numbers say they are computed", async () => {
  const bare = armoryCharacter();
  mem.putCharacter(armoryCharacter({ itemLevel: null, gearScore: null, equipment: bare.equipment.map((i) => ({ ...i, level: null })) }));
  vi.doMock("@/lib/equipped-item-tips", () => ({ loadEquippedItems: async () => ({ tips: new Map(), unknown: new Set(), levels: new Map([[16846, 66], [17069, 69]]) }) }));
  try {
    const out = await page({ a: VELKARA, b: TORVIN });
    expect(out).toContain('aria-label="Item level 66, from the game files"');
    // The deltas use the files' levels: head 66 against Torvin's 63.
    expect(out).toContain('data-delta="-3"');
    // (66 + 69) / 17, floored; Torvin's stored 12 is not marked.
    expect(out).toMatch(/Item level(?:<[^>]*>)*\s*7\*(?:<[^>]*>)*\s*12</);
    expect(out).toContain("* Computed on this page from the game files&#x27; item levels");
    expect(out).toContain("Velkara: computed from 17 of 17 slots");
  } finally {
    vi.doUnmock("@/lib/equipped-item-tips");
  }
});

test("a side with too few known item levels shows no item level or Gear Score, never a number from unknown slots counted 0", async () => {
  // Head and main hand from the files; the other 15 slots worn with no level anywhere.
  const worn = ["NECK", "SHOULDER", "BACK", "CHEST", "WRIST", "HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2", "OFF_HAND", "RANGED"]
    .map((slot, i) => ({ slot, itemId: 5000 + i, name: slot, level: null, quality: "RARE", inventoryType: slot }));
  mem.putCharacter(armoryCharacter({ itemLevel: null, gearScore: null, equipment: [...armoryCharacter().equipment.map((i) => ({ ...i, level: null })), ...worn] }));
  vi.doMock("@/lib/equipped-item-tips", () => ({ loadEquippedItems: async () => ({ tips: new Map(), unknown: new Set(), levels: new Map([[16846, 66], [17069, 69]]) }) }));
  try {
    const out = await page({ a: VELKARA, b: TORVIN });
    // QA round 7 at 390: the sentence repeated in four narrow cells. The cells say "— (2/17)"; one note under the table explains.
    expect(out).toMatch(/Item level(?:<[^>]*>)*\s*— \(2\/17\)(?:<[^>]*>)*\s*12</);
    expect(out).toMatch(/Gear Score(?:<[^>]*>)*\s*— \(2\/17\)/);
    expect(out.match(/Not enough item levels known yet/g)?.length).toBe(1);
    expect(out).toContain("— Not enough item levels known yet to give this number (Velkara: 2 of 17 slots).");
    expect(out).not.toContain("* Computed on this page");
  } finally {
    vi.doUnmock("@/lib/equipped-item-tips");
  }
});

test("the rank lines of each side, in rankText's words", async () => {
  const out = await page({ a: VELKARA, b: TORVIN });
  // Each is ranked within its own region and ruleset.
  expect(out).toContain("EU Normal · Item level #1 of 1");
  expect(out).toContain("US Normal · Item level #1 of 1");
});

test("the ranks of a side wrap in its own box, one per line on a phone; the character page keeps its columns", async () => {
  const lists = [...(await page({ a: VELKARA, b: TORVIN })).matchAll(/<ul data-rank-badges[^>]*class="([^"]*)"/g)].map((m) => m[1]);
  expect(lists).toHaveLength(2);
  for (const cls of lists) {
    // Three equal columns in half a page ran one badge over the next.
    expect(cls).not.toMatch(/grid-cols-[23]/);
    expect(cls).toContain("sm:flex-wrap");
    expect(cls).toContain("[&amp;_[data-badge]]:whitespace-normal");
  }
  const { RankBadges } = await import("../[region]/[slug]/sheet");
  expect(renderToStaticMarkup(<RankBadges ranks={[{ label: "EU Normal", href: "/armory" }]} />)).toContain('class="grid min-w-0 flex-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"');
});

test("with two sides, each can be changed by keeping the other", async () => {
  const out = await page({ a: VELKARA, b: TORVIN });
  expect(out).toMatch(/href="\/armory\/compare\?a=us%2Ftorvin-ashbrook"[^>]*>Compare Torvin with someone else/);
  expect(out).toMatch(/href="\/armory\/compare\?a=eu%2Fvelkara-duskmantle"[^>]*>Compare Velkara with someone else/);
  expect(await page({ a: VELKARA })).not.toContain("with someone else");
});

test("a hidden or missing side says so on its side; the other still renders", async () => {
  const out = await page({ a: VELKARA, b: "us/nobody-here" });
  expect(out).toContain("Velkara Duskmantle");
  expect(out).toMatch(/data-compare-missing="b"/);
  expect(out).toContain("No stored character at us/nobody-here");
  // The gear pairs still list A's side.
  expect(out).toContain("Giantstalker");
  await mem.hide("eu", "velkara-duskmantle");
  const hidden = await page({ a: VELKARA, b: TORVIN });
  expect(hidden).toMatch(/data-compare-missing="a"/);
  expect(hidden).toContain("Torvin Ashbrook");
  expect(hidden).not.toContain("Velkara");
});

test("both sides missing is a 404; so is the switch off", async () => {
  await expect(page({ a: "eu/nobody-here", b: "us/nobody-there" })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page({ a: "kr/bad", b: "nonsense" })).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page({})).rejects.toThrow("NEXT_NOT_FOUND");
  vi.stubEnv("EVERLOOT_ARMORY", "");
  await expect(page({ a: VELKARA, b: TORVIN })).rejects.toThrow("NEXT_NOT_FOUND");
});

test("with one side chosen the page offers the name search for the other", async () => {
  const out = await page({ a: VELKARA });
  expect(out).toContain("Velkara Duskmantle");
  expect(out).toMatch(/<form[^>]*action="\/armory\/compare"[^>]*method="get"/);
  expect(out).toContain('name="a" value="eu/velkara-duskmantle"');
  expect(out).toContain('name="q"');
  expect(out).toContain("Compare with");
});

test("storage out of reach says so instead of throwing", async () => {
  holder.store = new Proxy({} as ArmoryStore, { get: () => async () => { throw new Error("down"); } });
  const out = await page({ a: VELKARA, b: TORVIN });
  expect(out).toContain("data-armory-credit");
  expect(out).toMatch(/role="status"/);
});

test("the page stays out of search engines and places no ad", async () => {
  for (const search of [{ a: VELKARA, b: TORVIN }, { a: "eu/nobody", b: "us/nobody" }]) {
    const m = await meta(search);
    expect(m.robots).toEqual({ index: false, follow: false });
  }
  expect((await meta({ a: VELKARA, b: TORVIN })).title).toBe("Compare Velkara Duskmantle and Torvin Ashbrook");
});

test("the character page links Compare with… from its header", async () => {
  const out = renderToStaticMarkup(await (await import("../[region]/[slug]/page")).default({ params: Promise.resolve({ region: "eu", slug: "velkara-duskmantle" }) }));
  expect(out).toContain('href="/armory/compare?a=eu%2Fvelkara-duskmantle"');
  expect(out).toMatch(/>Compare<span class="max-sm:sr-only"> with…<\/span>/);
});

test("a count of 0 shows without a rank: it would only share the last place", async () => {
  mem.putCharacter(armoryCharacter({ region: "us", slug: "torvin-ashbrook", name: "Torvin", surname: "Ashbrook", class: "Warrior", classId: 1, itemLevel: 7, gearScore: null, honorableKills: 0 }));
  const out = await page({ a: VELKARA, b: TORVIN });
  expect(out).toContain("US Normal · Item level #1 of 1");
  expect(out).not.toContain("US Normal · Honorable kills");
  expect(out).toContain("EU Normal · Honorable kills #1 of 1");
});

test("a side whose stored total counted unknown items as 0 shows the number from the known levels, and no gear rank", async () => {
  // Issue #2184: one stored level of 66, the main hand's missing: floor(66 / 17) = 3 was stored.
  mem.putCharacter(armoryCharacter({ itemLevel: 3, gearScore: 5, equipment: armoryCharacter().equipment.map((i, k) => (k ? { ...i, level: null } : i)) }));
  vi.doMock("@/lib/equipped-item-tips", () => ({ loadEquippedItems: async () => ({ tips: new Map(), unknown: new Set(), levels: new Map([[17069, 69]]) }) }));
  try {
    const out = await page({ a: VELKARA, b: TORVIN });
    expect(out).toMatch(/Item level(?:<[^>]*>)*\s*7\*(?:<[^>]*>)*\s*12</);
    expect(out).not.toContain("EU Normal · Item level #");
    expect(out).toContain("US Normal · Item level #1 of 1");
  } finally {
    vi.doUnmock("@/lib/equipped-item-tips");
  }
});

test("a stored number the worn gear could not confirm stays, marked, with its note once under the table", async () => {
  mem.putCharacter(armoryCharacter({ itemLevel: 58, gearScore: 59, equipment: armoryCharacter().equipment.map((i) => ({ ...i, level: null })) }));
  const out = await page({ a: VELKARA, b: TORVIN });
  expect(out).toMatch(/Item level(?:<[^>]*>)*\s*58†(?:<[^>]*>)*\s*12</);
  expect(out).toMatch(/Gear Score(?:<[^>]*>)*\s*59†/);
  expect(out.match(/could not be checked against the gear worn now/g)).toHaveLength(1);
  expect(out).toContain("(Velkara: item levels known for 15 of 17 slots)");
  expect(out).toContain("EU Normal · Item level #1 of 1");
});

test("a stored number that counts game-file levels kept by a refresh is marked, with its note once under the table", async () => {
  mem.putCharacter(armoryCharacter({ itemLevel: 7, gearScore: 8, equipment: armoryCharacter().equipment.map((i, k) => (k ? i : { ...i, levelFromFiles: true as const })) }));
  const out = await page({ a: VELKARA, b: TORVIN });
  expect(out).toMatch(/Item level(?:<[^>]*>)*\s*7‡(?:<[^>]*>)*\s*12</);
  expect(out).toMatch(/Gear Score(?:<[^>]*>)*\s*8‡/);
  expect(out.match(/Counts the game files&#x27; item level/g)).toHaveLength(1);
  expect(out).toContain("(Velkara: 1 worn item)");
});
