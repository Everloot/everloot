import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import type { CreatureHeatView } from "@/lib/creature-heat-store";

/**
 * #1838: the creature page draws where players met the creature on its zone map, from the stored heat file only.
 * With no file the page is as before; with a file and no agreed position the Map tab still shows the heat.
 */

const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: {
    loadCorpus: store.loadCorpus,
    loadMarket: async () => ({ state: null, dataAsOf: null, unreachable: true }),
    loadCompletion: async () => ({ state: null, dataAsOf: null, unreachable: true }),
  },
}));
const assets = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => assets.value,
}));
const heat = vi.hoisted(() => ({ value: null as CreatureHeatView | null }));
vi.mock("@/lib/creature-heat-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/creature-heat-store")>()),
  loadStoredCreatureHeat: async () => heat.value,
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (url: string) => { throw new Error(`PERMANENT ${url}`); },
}));

import NpcPage from "./npcs/[id]/page";

let n = 0;
const base = (installId: string) => ({ installId, eventId: `e${n++}`, capturedAt: "2026-10-10T00:00:00.000Z" });
const records = (count: number) => ["install-a", "install-b", "install-c"].slice(0, count).map((i) => ({
  ...base(i), kind: "npc_sighting", positionKind: "npc", npcId: 1, name: "Guard Thomas", mapId: 1429, x: 40, y: 60, level: 25, reaction: "friendly",
}));
const rect = { left: 0, top: 0, right: 1, bottom: 1 };
const ELWYNN_ART = { maps: [{ uiMapId: 1429, kind: "zone", name: "Elwynn Forest", continentId: 0, heldBack: false, url: "https://a.test/maps/1429.webp", smallUrl: null, rect }], poi: new Map() };
const GRID = { npcId: 1, mapId: 1429, installs: 4, cells: Array.from({ length: 12 }, (_, x) => [30 + x, 55, x === 0 ? 4 : 3] as [number, number, number]) };
const file = (grids = [GRID]): CreatureHeatView => ({ dataAsOf: "2026-10-10T00:00:00.000Z", byNpc: new Map([[1, grids]]) });

beforeEach(() => {
  store.loadCorpus.mockReset().mockResolvedValue({ uploads: 3, records: records(3), dataAsOf: "2026-10-10T00:00:00.000Z" });
  assets.value = ELWYNN_ART;
  heat.value = null;
});

const page = async () => renderToStaticMarkup(await NpcPage({ params: Promise.resolve({ id: "1" }) }));
const mapTab = (html: string) => html.split('data-tab-panel="map"')[1]?.split('role="tabpanel"')[0] ?? "";

test("with no heat file, the Map tab is as before: marks and the pin table, no heat layer or label", async () => {
  const map = mapTab(await page());
  expect(map).toContain('data-mark="npc" data-agreed="true"');
  expect(map).toContain("Where Guard Thomas stands");
  expect(map).not.toContain("data-heat-layer");
  expect(map).not.toContain("data-heat-label");
});

test("with a heat file, the zone map draws the published cells under the marks, labelled with the installs", async () => {
  heat.value = file();
  const map = mapTab(await page());
  expect(map).toContain('data-heat-layer="true" data-heat-size="1"');
  expect(map.match(/data-heat-cell/g)).toHaveLength(12);
  expect(map.indexOf("data-heat-layer")).toBeLessThan(map.indexOf('data-mark="npc"'));
  expect(map).toContain("Heat: where players met Guard Thomas, from player uploads · 4 installs");
  expect(map).toContain("a heat layer of where players met it, from 4 installs");
  expect(map).toContain("Where Guard Thomas stands");
});

test("a thin grid is drawn in 2 x 2 blocks", async () => {
  heat.value = file([{ ...GRID, cells: [[30, 55, 3], [31, 54, 3], [40, 40, 5]] }]);
  const map = mapTab(await page());
  expect(map).toContain('data-heat-size="2"');
  expect(map.match(/data-heat-cell/g)).toHaveLength(2);
});

test("a very wide grid draws only its busiest cells", async () => {
  heat.value = file([{ ...GRID, cells: Array.from({ length: 10_000 }, (_, i) => [i % 100, Math.floor(i / 100), i === 5_050 ? 9 : 3] as [number, number, number]) }]);
  const map = mapTab(await page());
  expect(map.match(/data-heat-cell/g)).toHaveLength(2_500);
  expect(map).toContain('x="50" y="50"');
});

test("with heat and no agreed position, the Map tab shows the heat alone, with no empty pin table", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 2, records: records(2), dataAsOf: "2026-10-10T00:00:00.000Z" });
  heat.value = file();
  const map = mapTab(await page());
  expect(map).toContain("data-heat-layer");
  expect(map).not.toContain("data-mark=");
  expect(map).not.toContain("Where Guard Thomas stands");
});

test("heat on a zone the world map does not draw, or for another creature, shows nothing", async () => {
  heat.value = file([{ ...GRID, mapId: 999_999 }]);
  expect(mapTab(await page())).not.toContain("data-heat-layer");
  heat.value = { dataAsOf: null, byNpc: new Map([[2, [{ ...GRID, npcId: 2 }]]]) };
  expect(mapTab(await page())).not.toContain("data-heat-layer");
});
