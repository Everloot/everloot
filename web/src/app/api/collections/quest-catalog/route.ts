import { admit, attributionHeaders } from "@/lib/data-guard";
import { loadWorldFacts } from "@/lib/rollup-compute";
import { zoneByMapId, zoneContents } from "@/lib/zones";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store", ...attributionHeaders() };

/** The released zone pages' player-confirmed facts. No game-file quest titles or individual reports. */
export async function GET(request: Request) {
  const admitted = await admit(request, "corpus");
  if (admitted instanceof Response) return admitted;
  const facts = await loadWorldFacts();
  if (facts.unreachable) return Response.json({ error: "Quest catalog unavailable" }, { status: 503, headers: NO_STORE });

  const zones = [...zoneContents(facts)].flatMap(([mapId, here]) => {
    const zone = zoneByMapId(mapId);
    const names = new Map(here.npcs.map(({ npcId, name }) => [npcId, name]));
    const quests = here.quests
      .filter((quest) => quest.title !== null)
      .map(({ questId, title, level, giverNpcId, side }) => ({
        id: questId, title, level, npcId: giverNpcId, npc: giverNpcId === null ? null : names.get(giverNpcId) ?? null, side,
      }));
    return zone && quests.length ? [{ id: mapId, name: zone.name, quests }] : [];
  });
  return Response.json({ schema: 1, asOf: facts.dataAsOf ?? null, zones }, { headers: NO_STORE });
}
