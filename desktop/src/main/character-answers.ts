import { answerOnyxiaReadiness, isOnyxiaReadinessQuestion } from "../../../companion/src/bridge/raid-readiness";
import { ONYXIA_ENTRY_CHECKLIST, onyxiaAttunementHref } from "../../../web/src/lib/onyxia-attunement";
import { equipmentConditionSlotNames } from "../../../packages/protocol/src/equipment-condition";
import type { CharacterRow, CharactersInfo } from "../shared/types";
import type { AgentReply } from "./agent";
import type { RecipeEvidence } from "./character-crafting";
import { priceRows, type PricesFile } from "./market";
import { gold } from "../renderer/format";

export interface CharacterAnswers {
  characters(): CharactersInfo | Promise<CharactersInfo>;
  recipe?(characterId: string, query: number | string): Promise<RecipeEvidence | null>;
  prices?(): PricesFile | null;
  now?: () => Date;
}

type Intent = { kind: "onyxia" } | { kind: "quests"; ready: boolean; filter?: string }
  | { kind: "gear"; slot: string; item?: number } | { kind: "repairs" }
  | { kind: "craft"; query: number | string; crafts: number };

export function characterQuestion(question: string): Intent | null {
  if (isOnyxiaReadinessQuestion(question)) return { kind: "onyxia" };
  const q = question.replace(/^\/ask\s+/i, "").replace(/[?!]+$/, "").trim();
  if (/^(?:which|what) quests? (?:can i turn in|(?:of mine )?(?:are|is) ready to turn in)$/i.test(q)) return { kind: "quests", ready: true };
  const quests = /^(?:(?:show(?: me)? )?my (?:active quests|quest progress)|what(?:'s| is) my quest progress)(?: (?:on|for) (.+))?$/i.exec(q);
  if (quests) return { kind: "quests", ready: false, filter: quests[1]?.trim() };
  const compare = /^compare my (.+?) with (?:item\s+)?([1-9]\d{0,8})$/i.exec(q);
  if (compare) return { kind: "gear", slot: compare[1].toLowerCase(), item: Number(compare[2]) };
  if (/^(?:what|which) (?:of )?my gear needs? repairs?$|^does my gear need repairs?$/i.test(q)) return { kind: "repairs" };
  if (/^(?:show (?:me )?|find (?:me )?)?(?:a )?(?:headgear|head) upgrades? for me$/i.test(q)) return { kind: "gear", slot: "head" };
  const craft = /^(?:can i craft|craft|shopping list for) (?:([1-9]\d{0,2}) (?:batches? of )?)?recipe ([1-9]\d{0,8})$/i.exec(q);
  if (craft) return { kind: "craft", query: Number(craft[2]), crafts: craft[1] ? Number(craft[1]) : 1 };
  const byName = /^(?:can i craft|shopping list for) (?:([1-9]\d{0,2}) batches? of )?([^\p{Cc}|]{1,120})$/iu.exec(q);
  if (byName && !/\b(?:classic era|retail|hardcore|anniversary)\b/i.test(q)) return { kind: "craft", query: byName[2], crafts: byName[1] ? Number(byName[1]) : 1 };
  return null;
}

const fresh = (at: string, now: Date) => {
  const age = now.getTime() - Date.parse(at);
  return age >= 0 && age <= 30 * 60_000;
};
const nameOf = (character: CharacterRow) => `${character.character} of ${character.realm}`;
const refresh = "Log in as that character and type /reload, then ask again.";
const choose = "Choose a character in Chat to check their last saved data.";
const checkedAt = (at: string) => `Checked ${at} in the addon.`;
const reply = (text: string, sources: string[] = []): AgentReply => ({ text, model: null, sources, steps: [] });

function raidAccess(question: string, character: CharacterRow | undefined, now: Date): AgentReply {
  const details = character?.details;
  const capture = details?.onyxia;
  const level = details?.level;
  const checked = capture && answerOnyxiaReadiness({
    question, askedAt: capture.capturedAt, onyxia: capture,
    player: level == null ? undefined : { level },
  }, now);
  const guide = checked?.guide ?? `https://everloot.app${onyxiaAttunementHref()}`;
  const who = character ? nameOf(character) : null;
  const sources = [guide];
  let text = ONYXIA_ENTRY_CHECKLIST;
  if (checked?.capturedAt) {
    text = `${who}\n${checked.answer}\n${checkedAt(checked.capturedAt)}`;
    if (checked.questHref) sources.unshift(checked.questHref);
    if (character && /\b(?:ready|readiness|prepar\w*)\b/i.test(question)) {
      text += `\n\n${repairSummary(character, now)}`;
      const lockouts = character.progression;
      if (lockouts?.lockoutsCapturedAt && fresh(lockouts.lockoutsCapturedAt, now)) {
        const raid = lockouts.lockouts.find(({ instance }) => /onyxia/i.test(instance));
        text += raid ? `\nOnyxia lockout: ${raid.killed}/${raid.total} bosses defeated, resets ${raid.resetAt}.` : "\nThe saved lockouts had no entry named Onyxia.";
        text += ` ${checkedAt(lockouts.lockoutsCapturedAt)}`;
      } else text += "\nNo recent lockout check is available.";
    }
  } else if (!who) {
    text += " Choose a character in Chat to check their last saved Onyxia status.";
  } else if (!checked && capture) {
    text += ` The selected character (${who}) does not match the faction in this question.`;
  } else {
    text += ` ${who} has no recent Onyxia check. ${refresh}`;
  }
  return reply(text, sources);
}

function questProgress({ ready, filter }: Extract<Intent, { kind: "quests" }>, character: CharacterRow, now: Date): AgentReply {
  const log = character.details?.questLog;
  if (!log || !fresh(log.capturedAt, now)) return reply(`${nameOf(character)} has no recent quest log check. ${refresh}`);
  const query = filter?.toLowerCase();
  const matches = log.quests.filter((quest) => (!ready || quest.ready === true)
    && (!query || String(quest.id) === query || quest.title.toLowerCase().includes(query)));
  const lines = [nameOf(character), checkedAt(log.capturedAt)];
  const partial = !log.complete || (ready && log.quests.some((quest) => quest.ready === undefined));
  if (partial) lines.push("The saved quest log did not report every status.");
  if (!matches.length) {
    lines.push(ready ? "No quests were confirmed ready to turn in." : filter ? "No saved quest matches that name or ID." : "The saved log reported no active quests.");
  }
  const shown = matches.slice(0, 12);
  for (const quest of shown) {
    lines.push(`• ${quest.title}${quest.ready ? " · Ready to turn in" : ""}`);
    if (!quest.ready) {
      if (quest.objectives === undefined) lines.push("  Objective progress unavailable.");
      for (const objective of quest.objectives ?? []) {
        const progress = objective.have !== undefined && objective.need !== undefined ? ` (${objective.have}/${objective.need})` : "";
        lines.push(`  ${objective.text}${progress}${objective.finished ? " · Complete" : ""}`);
      }
    }
  }
  if (matches.length > shown.length) lines.push(`Showing ${shown.length} of ${matches.length}. Ask for your quest progress by title or ID to narrow the list.`);
  return reply(lines.join("\n"), shown.map(({ id }) => `https://everloot.app/database/quests/${id}`));
}

function repairSummary(character: CharacterRow, now: Date): string {
  const gear = character.details?.equipmentCondition;
  if (!gear || !fresh(gear.capturedAt, now)) return `Equipment condition is unavailable or stale. ${refresh}`;
  const measured = gear.slots.filter(({ current, maximum }) => current !== undefined && maximum !== undefined);
  if (!measured.length) return `The addon did not read durability values. ${checkedAt(gear.capturedAt)}`;
  const damaged = measured.filter(({ current, maximum }) => current! < maximum!);
  const lines = damaged.map(({ slot, current, maximum }) => `• ${equipmentConditionSlotNames[slot]}: ${current}/${maximum}${current === 0 ? " · Broken" : ""}`);
  return [lines.length ? "Equipment with durability loss" : "All equipment with a recorded durability value was at full durability.", ...lines, checkedAt(gear.capturedAt)].join("\n");
}

function compareGear({ slot, item }: Extract<Intent, { kind: "gear" }>, character: CharacterRow, now: Date): AgentReply {
  const details = character.details;
  const gear = details?.equipmentCondition;
  if (!gear || !fresh(gear.capturedAt, now)) return reply(`${nameOf(character)} has no recent equipment check. ${refresh}`);
  const index = equipmentConditionSlotNames.findIndex((name) => name.toLowerCase() === slot);
  if (index < 0) return reply(`Use a slot name such as Head, Chest, Main hand, or Finger 1.`);
  const equipped = gear.slots.find((entry) => entry.slot === index)?.itemId;
  if (!equipped) return reply(`${nameOf(character)} had nothing equipped in ${equipmentConditionSlotNames[index]}. ${checkedAt(gear.capturedAt)}`);
  const pair = `https://everloot.app/tools/item-compare?a=${equipped}`;
  const label = `${nameOf(character)} had item ${equipped} equipped in ${equipmentConditionSlotNames[index]}.`;
  if (item === equipped) return reply(`${label} That is the item you asked to compare. ${checkedAt(gear.capturedAt)}`);
  if (item) return reply(`${label} Open the comparison for recorded stats, tooltips and item sources. ${checkedAt(gear.capturedAt)}`, [`${pair}&b=${item}`, `https://everloot.app/database/items/${item}`]);
  const mage = details?.className.toLowerCase() === "mage" && details.level === 60;
  return reply(`${label} ${mage ? "Open the Mage headgear picker for alternatives and where to get them." : "Choose an alternative by item ID to compare stats."} ${checkedAt(gear.capturedAt)}`, [mage ? `${pair}&mode=mage-head&realm=${encodeURIComponent(character.realm)}` : pair]);
}

async function craftingPlan({ crafts, query }: Extract<Intent, { kind: "craft" }>, character: CharacterRow, now: Date, data: CharacterAnswers): Promise<AgentReply> {
  const recipe = await data.recipe?.(character.id, query);
  if (!recipe) return reply(`${nameOf(character)} has no unique saved learned recipe matching ${query}. Open that character’s own profession window, then /reload and try the exact recipe name or ID.`);
  const lines = [`${nameOf(character)} · ${recipe.name ?? `Recipe ${recipe.recipeId}`} was recorded as learned.`];
  if (recipe.recordedAt) lines.push(`Profession last scanned ${recipe.recordedAt}.`);
  const sources = recipe.itemId ? [`https://everloot.app/database/items/${recipe.itemId}`] : [];
  if (recipe.minimum !== null && recipe.maximum !== null) {
    const minimum = recipe.minimum * crafts, maximum = recipe.maximum * crafts;
    lines.push(`${crafts} ${crafts === 1 ? "craft yields" : "crafts yield"} ${minimum === maximum ? minimum : `${minimum}–${maximum}`} of item ${recipe.itemId}.`);
  }
  if (!recipe.reagents) return reply([...lines, "The saved recipe does not specify a single reagent list. Check the in-game profession window for alternatives."].join("\n"), sources);
  if (!recipe.reagents.length) return reply([...lines, "The saved schematic lists no required reagents. Check the profession window for cooldowns and access."].join("\n"), sources);

  const bags = recipe.stock.find((location) => location.location === "bags");
  const bank = recipe.stock.find((location) => location.location === "bank");
  const freshBags = bags && fresh(bags.capturedAt, now) ? bags : undefined;
  const freshBank = bank && fresh(bank.capturedAt, now) ? bank : undefined;
  lines.push(freshBags ? `Bags checked ${freshBags.capturedAt}.` : "No recent bag capture. The quantities below are total requirements.");
  lines.push(freshBank ? `Bank checked ${freshBank.capturedAt}.` : "Bank counts were unavailable or stale, so check the bank before buying.");
  const prices = data.prices?.();
  const faction = character.details?.faction;
  const realm = character.realm.trim().toLowerCase();
  const realmPath = realm.replace(/['’]/g, "").replace(/[\s-]+/g, "-").replace(/-+$/, "");
  for (const { itemId, count } of recipe.reagents) {
    const required = count * crafts;
    const carried = freshBags?.items.find((item) => item.itemId === itemId)?.count ?? 0;
    const stored = freshBank?.items.find((item) => item.itemId === itemId)?.count ?? 0;
    const withdraw = freshBags ? Math.min(stored, Math.max(0, required - carried)) : 0;
    const short = Math.max(0, required - carried - withdraw);
    const status = freshBags ? ` · ${carried} in bags${withdraw ? ` · withdraw ${withdraw}` : ""} · still need ${short}` : "";
    lines.push(`• Item ${itemId} ×${required}${status}`);
    sources.push(`https://everloot.app/database/items/${itemId}`);
    if (!short) continue;
    const vendor = recipe.vendors.find((quote) => quote.itemId === itemId && quote.observedAt <= now.getTime() / 1000
      && now.getTime() / 1000 - quote.observedAt <= 14 * 86_400);
    if (vendor) lines.push(`  Your vendor quote from ${new Date(vendor.observedAt * 1000).toISOString().slice(0, 10)}: ${gold(vendor.copper)} per unit.`);
    const observations = prices ? priceRows(prices, itemId).filter((row) => row.realm === realm && row.house &&
      (row.house === faction || row.house === "Neutral") && row.min > 0 && row.quantity > 0) : [];
    for (const row of observations) {
      const day = Date.parse(`${row.day}T00:00:00Z`), age = now.getTime() - day;
      if (!Number.isFinite(day) || age < 0 || age >= 2 * 86_400_000) continue;
      lines.push(`  ${row.house} AH from ${row.day}: ${gold(row.min)} lowest listed per unit (${row.quantity} observed across listings).`);
    }
    sources.push(`https://everloot.app/tools/auctions/${encodeURIComponent(realmPath === "item" ? "item-realm" : realmPath)}/${itemId}`);
  }
  const sales = recipe.receipts.filter(({ observedAt }) => observedAt <= now.getTime() / 1000 && now.getTime() / 1000 - observedAt <= 7 * 86_400);
  if (sales.length) {
    const quantity = sales.reduce((total, row) => total + row.count, 0);
    const proceeds = sales.reduce((total, row) => total + row.total, 0);
    lines.push(`Paid auction receipts over the past 7 days: ${quantity} sold, ${gold(proceeds)} in net sale proceeds (${gold(Math.floor(proceeds / quantity))} per unit). Crafting costs are separate.`);
  }
  lines.push("Item pages show recorded vendor sources. Check current listings and the profession window for cooldowns before buying or crafting.");
  return reply(lines.join("\n"), [...new Set(sources)]);
}

export async function answerForCharacter(question: string, intent: Intent, id: string | undefined, data: CharacterAnswers): Promise<AgentReply> {
  const selected = id ? (await data.characters()).characters.find((character) => character.id === id) : undefined;
  const now = data.now?.() ?? new Date();
  if (intent.kind === "onyxia") return raidAccess(question, selected, now);
  if (!selected) return reply(choose);
  if (intent.kind === "quests") return questProgress(intent, selected, now);
  if (intent.kind === "repairs") return reply(`${nameOf(selected)}\n${repairSummary(selected, now)}`);
  if (intent.kind === "craft") return craftingPlan(intent, selected, now, data);
  return compareGear(intent, selected, now);
}
