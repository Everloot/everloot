import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { luaString } from "./bridge/lua";

const ADDON = "EverlootQuestCatalog";
const MAX_BYTES = 4_000_000;
type Quest = { id: number; title: string; level: number | null; npcId: number | null; npc: string | null; side: string | null };
type Zone = { id: number; name: string; quests: Quest[] };
type Catalog = { schema: 1; asOf: string | null; zones: Zone[] };
const positive = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const text = (s: unknown, max: number) => typeof s === "string" && s.length > 0 && s.length <= max;
// Pipes are WoW font-string markup. A reported name must display as text.
const literal = (s: string) => luaString(s.replaceAll("|", "||"));

function parse(raw: unknown): Catalog {
  const data = raw as Partial<Catalog> | null;
  if (!data || data.schema !== 1 || (data.asOf !== null && !text(data.asOf, 32)) ||
    !Array.isArray(data.zones) || data.zones.length > 300) throw new Error("Invalid quest catalog");
  let count = 0;
  for (const zone of data.zones) {
    if (!zone || !positive(zone.id) || !text(zone.name, 120) || !Array.isArray(zone.quests)) throw new Error("Invalid quest zone");
    count += zone.quests.length;
    if (count > 20_000) throw new Error("Quest catalog exceeds size limit");
    for (const q of zone.quests) {
      if (!q || !positive(q.id) || !text(q.title, 200) || (q.level !== null && !positive(q.level)) ||
        (q.npcId !== null && !positive(q.npcId)) || (q.npc !== null && !text(q.npc, 120)) ||
        (q.side !== null && !["alliance", "horde", "both"].includes(q.side))) throw new Error("Invalid catalog quest");
    }
  }
  return data as Catalog;
}

export async function refreshQuestCatalog(options: {
  endpoint: string; addonsDir: string; current: () => boolean; fetch?: typeof fetch;
}) {
  if (!options.current()) return;
  const url = new URL("/api/collections/quest-catalog", options.endpoint);
  const response = await (options.fetch ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return;
  if (!response.ok) throw new Error(`Quest catalog: HTTP ${response.status}`);
  const payload = await response.text();
  if (Buffer.byteLength(payload) > MAX_BYTES) throw new Error("Quest catalog exceeds size limit");
  const catalog = parse(JSON.parse(payload));
  const zones = catalog.zones.map((z) => {
    const quests = z.quests.map((q) => `{id=${q.id},title=${literal(q.title)},level=${q.level ?? "nil"},` +
      `npcId=${q.npcId ?? "nil"},npc=${q.npc === null ? "nil" : literal(q.npc)},side=${q.side === null ? "nil" : luaString(q.side)}}`);
    return `{id=${z.id},name=${literal(z.name)},quests={\n${quests.join(",\n")}\n}}`;
  });
  if (!options.current()) return;
  const dir = join(options.addonsDir, ADDON);
  mkdirSync(dir, { recursive: true });
  const contents = `-- Everloot community quest reports, CC BY-SA 4.0. https://everloot.app/database\n` +
    `EverlootQuestCatalog = {schema=1,asOf=${catalog.asOf === null ? "nil" : luaString(catalog.asOf)},zones={\n${zones.join(",\n")}\n}}\n`;
  const files = [
    [`${ADDON}.lua`, contents],
    [`${ADDON}.toc`, `## Interface: 16001\n## Title: Everloot Quest Catalog\n## Notes: Community quests refreshed by Everloot Desktop.\n${ADDON}.lua\n`],
  ] as const;
  for (const [file, body] of files) {
    const path = join(dir, file);
    writeFileSync(`${path}.tmp`, body);
    renameSync(`${path}.tmp`, path);
  }
}
