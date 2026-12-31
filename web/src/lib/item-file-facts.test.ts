import { describe, expect, it } from "vitest";
import type { ItemTip, SiteAssets, readItemTips } from "@/lib/game-assets";
import { itemFilesFor, itemFilesFromTip } from "./item-file-facts";

const tip = (over: Partial<ItemTip> = {}): ItemTip => ({
  name: "Linen Cloth", color: "#fff", quality: "Common", icon: null, partial: false, why: [],
  lines: ["Linen Cloth", "Item Level 5", "Stacks to 20", "Sell Price: 13 copper"],
  label: "found in game files, unconfirmed · build 71346", level: 5, required: 0, binding: 0, vendorSellCopper: 13,
  ...over,
});
const assets = { version: "1.60.1.71346" } as SiteAssets;
type Read = Awaited<ReturnType<typeof readItemTips>>;
const read = (over: Partial<Read> = {}): Read => ({ tips: new Map(), icons: new Map(), unreachable: false, degraded: false, indexed: true, malformed: false, ...over });
const readers = (shows: boolean, result: Read, siteAssets: SiteAssets | null = assets) => ({
  showsTip: async () => shows,
  assets: async () => siteAssets,
  tips: (async () => result) as unknown as typeof readItemTips,
});
const unshown = { label: null, itemLevel: null, requiredLevel: null, binding: null, sellPriceCopper: null, stackSize: null };

describe("item_page game-file facts", () => {
  it("reads the same tooltip the item page shows, 0 levels as none", () => {
    expect(itemFilesFromTip(tip())).toEqual({
      status: "shown", label: "found in game files, unconfirmed · build 71346",
      itemLevel: 5, requiredLevel: null, binding: null, sellPriceCopper: 13, stackSize: 20,
    });
    const gear = itemFilesFromTip(tip({ lines: ["Sword", "Binds when picked up", "Requires Level 10"], required: 10, vendorSellCopper: undefined }));
    expect(gear).toMatchObject({ requiredLevel: 10, binding: "Binds when picked up", sellPriceCopper: null, stackSize: null });
  });

  it("carries no name, icon or other tooltip text (DATA_POLICY.md, 2026-12-28)", () => {
    const facts = itemFilesFromTip(tip({
      name: "Secret Blade", icon: "https://assets.example.test/icons/secret.png",
      lines: ["Secret Blade", "Binds when equipped", "Equip: Increases something.", "\"Flavour text\"", "Stacks to 5"],
    }));
    expect(Object.keys(facts).sort()).toEqual(["binding", "itemLevel", "label", "requiredLevel", "sellPriceCopper", "stackSize", "status"]);
    expect(JSON.stringify(facts)).not.toMatch(/Secret Blade|assets\.example|Equip:|Flavour/);
  });

  it("withholds an item the page would not show a tooltip for, without reading the files", async () => {
    let readFiles = false;
    const r = { ...readers(false, read({ tips: new Map([[2589, tip()]]) })), assets: async () => { readFiles = true; return assets; } };
    expect(await itemFilesFor(2589, r)).toEqual({ status: "withheld", ...unshown });
    expect(readFiles).toBe(false);
  });

  it("shows a reported item's facts", async () => {
    expect(await itemFilesFor(2589, readers(true, read({ tips: new Map([[2589, tip()]]) })))).toMatchObject({ status: "shown", sellPriceCopper: 13 });
  });

  it("says not in the files only after a whole read; a failed or broken read is unread", async () => {
    expect(await itemFilesFor(2589, readers(true, read()))).toEqual({ status: "not_in_files", ...unshown });
    expect(await itemFilesFor(2589, readers(true, read({ unreachable: true })))).toMatchObject({ status: "unread" });
    expect(await itemFilesFor(2589, readers(true, read({ degraded: true })))).toMatchObject({ status: "unread" });
    expect(await itemFilesFor(2589, readers(true, read({ indexed: false })))).toMatchObject({ status: "unread" });
    expect(await itemFilesFor(2589, readers(true, read({ malformed: true })))).toMatchObject({ status: "unread" });
    expect(await itemFilesFor(2589, readers(true, read(), null))).toMatchObject({ status: "unread" });
  });
});
