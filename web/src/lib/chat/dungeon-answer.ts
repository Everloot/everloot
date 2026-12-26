import { NAME_ALIASES, sameTitle } from "@kb/name-aliases";
import { bossHref } from "@/lib/bosses";
import { loadingArt, loadSiteAssets } from "@/lib/game-assets";
import { bossRows, groupSizeLabel, instanceHref, instanceQuests, instanceRows, levelLabel, loadInstanceSightings, type InstancePlace } from "@/lib/instances";
import { mapHref } from "@/lib/map-view";
import { loadWorldFacts } from "@/lib/rollup-compute";
import { absoluteUrl } from "@/lib/seo";
import { wikiHref, type WikiPage } from "@/lib/wiki";
import { prepPage } from "@/lib/wiki-dungeon";
import { SIDE_LABEL } from "@/lib/world-lists";
import type { ChatReply } from "./agent";
import type { DungeonQuestion } from "./dungeons";

const visible = (text: string) => text.replace(/[\[\]`*\r\n]/g, "").trim();
const link = (label: string, href: string) => `[${visible(label)}](${href})`;
const coords = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/** One reviewed approach sentence, when its guide covers the same outdoor zone as the pin. */
function approach(guide: WikiPage, place: InstancePlace): string | null {
  if (guide.binds.zone !== place.mapId) return null;
  const section = guide.blocks.findIndex((block) => block.type === "heading" && block.text === "Getting there");
  if (section < 0) return null;
  const paragraph = guide.blocks[section + 1];
  if (paragraph?.type !== "paragraph") return null;
  const prose = paragraph.inline.map((part) => {
    if (part.kind === "text") return part.text;
    if (part.kind === "entity" && part.entity === "zone" && part.id === place.mapId) return place.zoneName;
    return "\u0000";
  }).join("");
  const sentence = /^.{12,280}?\.(?=\s|$)/.exec(prose)?.[0];
  return sentence && !/[\u0000[\]()]/.test(sentence) ? visible(sentence) : null;
}

export async function dungeonAnswer({ name, topic, spanish = false }: DungeonQuestion): Promise<ChatReply | null> {
  const alias = name.toLowerCase();
  const target = Object.hasOwn(NAME_ALIASES, alias) ? NAME_ALIASES[alias]! : name;
  const seen = await loadInstanceSightings();
  const matches = [...instanceRows(seen.unreachable ? {} : seen).values()].filter((row) => row.name && sameTitle(row.name, target));
  const row = matches.length === 1 ? matches[0] : undefined;
  if (!row?.name) return null;
  const title = visible(row.name);
  const href = instanceHref(row.instanceMapId, row.name);
  const lines: string[] = [];

  switch (topic) {
    case "visit": {
      const places = row.confirmed.length ? row.confirmed : row.files;
      const primary = places[0];
      const prep = prepPage(row.instanceMapId);
      lines.push(primary
        ? spanish ? `La entrada de **${title}** está en **${visible(primary.zoneName)}**.` : `**${title}** is entered from **${visible(primary.zoneName)}**.`
        : spanish ? `Everloot aún no tiene coordenadas registradas para la entrada de **${title}**.` : `Everloot has no recorded entrance coordinates for **${title}** yet.`);
      if (places.length) {
        lines.push("", ...places.map((place) => {
          const evidence = "installs" in place
            ? spanish ? `Coinciden ${place.installs} instalaciones` : `${place.installs} installs agree`
            : spanish ? "Archivos del juego, sin confirmar" : "Game files, unconfirmed";
          return `- **${visible(place.zoneName)} ${coords(place.x)}, ${coords(place.y)}** · ${link(spanish ? "Ver ubicación en el mapa" : "Open map pin", mapHref(place))} · ${evidence}`;
        }));
      }
      const directions = !spanish && prep && primary ? approach(prep, primary) : null;
      if (directions && prep) lines.push("", directions, link("Getting there guide", `${wikiHref(prep.slug)}#getting-there`));
      const level = levelLabel(row.level);
      const group = groupSizeLabel(row.difficulties);
      if (level || group) lines.push("", [level && `${spanish ? "Nivel" : "Level"} ${level}`, group && `${group} ${spanish ? "jugadores" : "players"}`].filter(Boolean).join(" · ")
        + (spanish ? " (archivos del juego, sin confirmar)" : " (game files)"));
      const assets = await loadSiteAssets();
      const floors = assets?.instanceMaps?.get(row.instanceMapId)?.filter((floor) => !floor.heldBack) ?? [];
      const loading = loadingArt(assets, row.instanceMapId);
      lines.push("", [
        floors.length ? link(spanish ? "Ver los mapas de la mazmorra" : "View interior dungeon maps", `${href}#maps`) : spanish ? "Mapa interior no disponible." : "Interior dungeon map unavailable.",
        loading && link(spanish ? "Ver la pantalla de carga" : "View loading screen", loading.url),
        prep && !directions && link(spanish ? "Leer la guía de la mazmorra" : "Read the dungeon guide", wikiHref(prep.slug)),
      ].filter(Boolean).join(" · "));
      break;
    }
    case "bosses": {
      const bosses = bossRows(row);
      lines.push(`**${spanish ? "Jefes de" : "Bosses in"} ${title}**`, "");
      if (!bosses.length) lines.push(spanish ? "Everloot aún no tiene encuentros registrados para esta instancia." : "Everloot has no recorded encounters for this instance yet.");
      for (const boss of bosses.slice(0, 16)) {
        const evidence = spanish ? boss.boss ? "Encuentro reportado por jugadores" : "Archivos del juego, sin confirmar"
          : boss.boss ? "Player-reported encounter" : "Game files, unconfirmed";
        lines.push(`- ${link(boss.name ?? `${spanish ? "Encuentro" : "Encounter"} ${boss.encounterId}`, bossHref(boss.encounterId, boss.name))} · ${evidence}`);
      }
      lines.push("", link(spanish ? "Ver todos los jefes" : "Open the full boss list", `${href}#bosses`));
      break;
    }
    case "loot": {
      const bosses = bossRows(row).filter((boss) => boss.boss?.npcIds.length);
      lines.push(`**${spanish ? "Botín de jefes de" : "Boss loot in"} ${title}**`, "");
      lines.push(bosses.length
        ? spanish ? "Elige un jefe para consultar su botín, la rareza y el tamaño de la muestra." : "Choose a boss to check its drops, rarity and sample size."
        : spanish ? "Everloot aún no tiene tablas de botín de jefes para esta instancia." : "Everloot has no boss loot tables tied to this instance yet.");
      for (const boss of bosses.slice(0, 16)) {
        lines.push(`- ${link(boss.name ?? `${spanish ? "Encuentro" : "Encounter"} ${boss.encounterId}`, `${href}?boss=${boss.encounterId}#loot`)}`);
      }
      lines.push("", link(spanish ? "Ver la tabla de botín" : "Open the dungeon loot table", `${href}#loot`));
      break;
    }
    case "quests": {
      const world = await loadWorldFacts();
      const quests = world.unreachable ? [] : instanceQuests(world, row.name, seen.asOf);
      lines.push(`**${spanish ? "Misiones de" : "Quests in"} ${title}**`, "");
      if (!quests.length) lines.push(world.unreachable
        ? spanish ? "Los reportes de misiones no están disponibles por el momento." : "Quest reports are temporarily unavailable."
        : spanish ? "Todavía no hay suficientes reportes para listar misiones de esta mazmorra." : "No quests have enough reports to list under this dungeon's quest-log header yet.");
      for (const quest of quests.slice(0, 12)) {
        const side = quest.side && SIDE_LABEL[quest.side];
        const faction = spanish && side ? side === "Alliance" ? "Alianza" : side === "Both" ? "Ambas facciones" : side : side;
        const facts = [quest.level !== null && `${spanish ? "Nivel" : "Level"} ${quest.level}`, faction].filter(Boolean).join(" · ");
        lines.push(`- ${link(quest.title ?? `${spanish ? "Misión" : "Quest"} ${quest.questId}`, `/database/quests/${quest.questId}`)}${facts ? ` · ${facts}` : ""}`);
      }
      lines.push("", link(spanish ? "Ver las misiones de la mazmorra" : "Open the dungeon quest list", `${href}#quests`));
      break;
    }
  }

  const text = lines.join("\n");
  return { text, model: null, pages: [absoluteUrl(href)], sources: [], steps: [{ tool: "dungeon_guide", input: `${topic}:${title}`, chars: text.length }] };
}
