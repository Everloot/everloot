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

export async function dungeonAnswer({ name, topic }: DungeonQuestion): Promise<ChatReply | null> {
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
        ? `**${title}** is entered from **${visible(primary.zoneName)}**.`
        : `Everloot has no recorded entrance coordinates for **${title}** yet.`);
      if (places.length) {
        lines.push("", ...places.map((place) => {
          const evidence = "installs" in place ? `${place.installs} installs agree` : "Game files, unconfirmed";
          return `- **${visible(place.zoneName)} ${coords(place.x)}, ${coords(place.y)}** · ${link("Open map pin", mapHref(place))} · ${evidence}`;
        }));
      }
      const directions = prep && primary ? approach(prep, primary) : null;
      if (directions && prep) lines.push("", directions, link("Getting there guide", `${wikiHref(prep.slug)}#getting-there`));
      const level = levelLabel(row.level);
      const group = groupSizeLabel(row.difficulties);
      if (level || group) lines.push("", [level && `Level ${level}`, group && `${group} players`].filter(Boolean).join(" · ") + " (game files)");
      const assets = await loadSiteAssets();
      const floors = assets?.instanceMaps?.get(row.instanceMapId)?.filter((floor) => !floor.heldBack) ?? [];
      const loading = loadingArt(assets, row.instanceMapId);
      lines.push("", [
        floors.length ? link("View interior dungeon maps", `${href}#maps`) : "Interior dungeon map unavailable.",
        loading && link("View loading screen", loading.url),
        prep && !directions && link("Read the dungeon guide", wikiHref(prep.slug)),
      ].filter(Boolean).join(" · "));
      break;
    }
    case "bosses": {
      const bosses = bossRows(row);
      lines.push(`**Bosses in ${title}**`, "");
      if (!bosses.length) lines.push("Everloot has no recorded encounters for this instance yet.");
      for (const boss of bosses.slice(0, 16)) {
        lines.push(`- ${link(boss.name ?? `Encounter ${boss.encounterId}`, bossHref(boss.encounterId, boss.name))} · ${boss.boss ? "Player-reported encounter" : "Game files, unconfirmed"}`);
      }
      lines.push("", link("Open the full boss list", `${href}#bosses`));
      break;
    }
    case "loot": {
      const bosses = bossRows(row).filter((boss) => boss.boss?.npcIds.length);
      lines.push(`**Boss loot in ${title}**`, "");
      lines.push(bosses.length ? "Choose a boss to check its drops, rarity and sample size." : "Everloot has no boss loot tables tied to this instance yet.");
      for (const boss of bosses.slice(0, 16)) {
        lines.push(`- ${link(boss.name ?? `Encounter ${boss.encounterId}`, `${href}?boss=${boss.encounterId}#loot`)}`);
      }
      lines.push("", link("Open the dungeon loot table", `${href}#loot`));
      break;
    }
    case "quests": {
      const world = await loadWorldFacts();
      const quests = world.unreachable ? [] : instanceQuests(world, row.name, seen.asOf);
      lines.push(`**Quests in ${title}**`, "");
      if (!quests.length) lines.push(world.unreachable ? "Quest reports are temporarily unavailable." : "No quests have enough reports to list under this dungeon's quest-log header yet.");
      for (const quest of quests.slice(0, 12)) {
        const facts = [quest.level !== null && `Level ${quest.level}`, quest.side && SIDE_LABEL[quest.side]].filter(Boolean).join(" · ");
        lines.push(`- ${link(quest.title ?? `Quest ${quest.questId}`, `/database/quests/${quest.questId}`)}${facts ? ` · ${facts}` : ""}`);
      }
      lines.push("", link("Open the dungeon quest list", `${href}#quests`));
      break;
    }
  }

  const text = lines.join("\n");
  return { text, model: null, pages: [absoluteUrl(href)], sources: [], steps: [{ tool: "dungeon_guide", input: `${topic}:${title}`, chars: text.length }] };
}
