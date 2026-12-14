import type { DropRate, DropSource } from "@kb/drop-rollup";
import { MIN_FARM_WINDOWS, type FarmLoot } from "./farm-value";

/** Use the same confirmed, post-recheck windows on the NPC detail and the Farming page. */
export function farmLootByNpc(rates: readonly DropRate[], sources: readonly DropSource[]): Map<number, FarmLoot> {
  const copper = new Map(sources.flatMap((source) => source.sourceNpcId === undefined ? [] : [[source.sourceNpcId, source] as const]));
  const result = new Map<number, FarmLoot>();
  for (const row of rates) {
    if (!row.public || row.sourceNpcId === undefined || row.kills < MIN_FARM_WINDOWS || !Number.isSafeInteger(row.units) || row.units <= 0) continue;
    const coin = copper.get(row.sourceNpcId);
    const loot = result.get(row.sourceNpcId) ?? {
      windows: row.kills, reporters: row.reporters,
      averageCopper: coin?.kills === row.kills ? coin.averageCopper : null,
      items: [],
    };
    loot.items.push({ itemId: row.itemId, units: row.units });
    result.set(row.sourceNpcId, loot);
  }
  return result;
}
