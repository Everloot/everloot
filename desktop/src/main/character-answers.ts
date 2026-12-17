import { answerOnyxiaReadiness, isOnyxiaReadinessQuestion } from "../../../companion/src/bridge/raid-readiness";
import { ONYXIA_ENTRY_CHECKLIST, onyxiaAttunementHref } from "../../../web/src/lib/onyxia-attunement";
import { evaluateCraft, rankCrafts, realmSlugOf, utcToday, type ItemQuotes } from "../../../web/src/lib/crafting-profit";
import { ENTRY_UNVERIFIED, FOREVER_RAIDS, foreverRaid, NO_ATTUNEMENT, RAID_PREP, type ForeverRaid } from "../../../web/src/lib/forever-raids";
import type { ItemRef } from "../../../web/src/lib/chat/items";
import { equipmentConditionSlotNames } from "../../../packages/protocol/src/equipment-condition";
import attunementCatalog from "../../../addon/data/attunements.json";
import type { AttunementChain } from "../../../web/src/lib/attunements";
import type { CharacterRow, CharactersInfo } from "../shared/types";
import type { AgentReply } from "./agent";
import type { CharacterActivity } from "./character-activity";
import type { RecipeEvidence } from "./character-crafting";
import type { LiveGold } from "./live-gold";
import { priceRows, type PricesFile } from "./market";
import { gold } from "../renderer/format";

export interface CharacterAnswers {
  characters(): CharactersInfo | Promise<CharactersInfo>;
  recipe?(characterId: string, query: number | string): Promise<RecipeEvidence | null>;
  activity?(characterId: string): CharacterActivity | null;
  resolveItem?(name: string): Promise<ItemRef | null>;
  liveGold?(): Promise<LiveGold | null>;
  prices?(): PricesFile | null;
  now?: () => Date;
}

type Intent = { kind: "onyxia" } | { kind: "quests"; ready: boolean; filter?: string }
  | { kind: "gear"; slot: string; item?: number } | { kind: "repairs" }
  | { kind: "stock"; item: number | string } | { kind: "sales" } | { kind: "listings" } | { kind: "farm"; compare: boolean } | { kind: "sell-crafts" }
  | { kind: "raid"; raid: ForeverRaid } | { kind: "all-raids" }
  | { kind: "travel"; field: "zone" | "hearth" }
  | { kind: "gold" } | { kind: "sources" }
  | { kind: "craft"; query: number | string; crafts: number };

export function characterQuestion(question: string): Intent | null {
  if (isOnyxiaReadinessQuestion(question)) return { kind: "onyxia" };
  const q = question.replace(/^\/ask\s+/i, "").replace(/[?!]+$/, "").trim();
  if (/^am i ready for (?:all three|the three) raids$/i.test(q)) return { kind: "all-raids" };
  const raid = foreverRaid(/^(?:am i ready for|can i enter) (.+)$/i.exec(q)?.[1] ?? null);
  if (raid) return { kind: "raid", raid };
  if (/^(?:which|what) quests? (?:can i turn in|(?:of mine )?(?:are|is) ready to turn in)$/i.test(q)) return { kind: "quests", ready: true };
  const nextQuest = /^(?:what(?:'s| is) next for|show (?:me )?the route for) quest ([1-9]\d{0,9})$/i.exec(q);
  if (nextQuest) return { kind: "quests", ready: false, filter: nextQuest[1] };
  const quests = /^(?:(?:show(?: me)? )?my (?:active quests|quest progress)|what(?:'s| is) my quest progress)(?: (?:on|for) (.+))?$/i.exec(q);
  if (quests) return { kind: "quests", ready: false, filter: quests[1]?.trim() };
  const compare = /^compare my (.+?) with (?:item\s+)?([1-9]\d{0,8})$/i.exec(q);
  if (compare) return { kind: "gear", slot: compare[1].toLowerCase(), item: Number(compare[2]) };
  if (/^(?:what|which) (?:of )?my gear needs? repairs?$|^does my gear need repairs?$/i.test(q)) return { kind: "repairs" };
  if (/^(?:show (?:me )?|find (?:me )?)?(?:a )?(?:headgear|head) upgrades? for me$/i.test(q)) return { kind: "gear", slot: "head" };
  const stock = /^(?:how many (?:of )?item\s+([1-9]\d{0,9}) do i (?:have|own)|(?:check|show(?: me)?) (?:my )?stock (?:of|for) item\s+([1-9]\d{0,9}))$/i.exec(q);
  if (stock) return { kind: "stock", item: Number(stock[1] ?? stock[2]) };
  const namedStock = /^(?:how many ([\p{L}\p{N} .'’()\-]{1,120}) do i have in my (?:bags|bank)|(?:check|show(?: me)?) my stock (?:of|for) ([\p{L}\p{N} .'’()\-]{1,120}))$/iu.exec(q);
  if (namedStock) return { kind: "stock", item: (namedStock[1] ?? namedStock[2]).trim() };
  if (/^what auctions do i have listed$|^show (?:me )?my (?:active|owned) auctions$/i.test(q)) return { kind: "listings" };
  if (/^what did i sell (?:this week|in the (?:last|past) 7 days)$|^show (?:me )?my (?:auction )?sales$/i.test(q)) return { kind: "sales" };
  if (/^what should i craft (?:to sell|for gold|to make gold)$/i.test(q)) return { kind: "sell-crafts" };
  if (/^(?:how did my last farming session go|show (?:me )?my (?:last|latest) farming session)$/i.test(q)) return { kind: "farm", compare: false };
  if (/^where did i make the most gold per hour$|^compare my farming zones$/i.test(q)) return { kind: "farm", compare: true };
  if (/^how much gold do i have$|^show (?:me )?my gold balance$/i.test(q)) return { kind: "gold" };
  if (/^where is my hearthstone (?:set|bound)$|^where did i bind my hearthstone$/i.test(q)) return { kind: "travel", field: "hearth" };
  if (/^what zone did i log out in$|^where was my character last seen$/i.test(q)) return { kind: "travel", field: "zone" };
  if (/^what character data is saved$|^show my saved data sources$/i.test(q)) return { kind: "sources" };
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
      const fire = details?.fireResistance;
      text += fire && fresh(fire.capturedAt, now)
        ? `\nFire resistance: ${fire.value}. ${checkedAt(fire.capturedAt)} The character-sheet value can include active effects.`
        : "\nNo recent fire-resistance capture. Check the character sheet in game.";
      text += `\n${lockoutAnswer(character, "Onyxia", /onyxia/i, now)}`;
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

function lockoutAnswer(character: CharacterRow, name: string, match: RegExp, now: Date): string {
  const progression = character.progression;
  if (!progression?.lockoutsCapturedAt || !fresh(progression.lockoutsCapturedAt, now)) return "No recent lockout check is available.";
  const lockouts = progression.lockouts.filter(({ instance, resetAt }) => match.test(instance) && Date.parse(resetAt) > now.getTime());
  const lines = lockouts.length ? lockouts.map((row) => `${name}${row.difficulty ? ` (${row.difficulty})` : ""} lockout: ${row.killed}/${row.total} bosses defeated, resets ${row.resetAt}.`)
    : [`The saved lockouts had no active entry named ${name}.`];
  return [...lines, checkedAt(progression.lockoutsCapturedAt)].join("\n");
}

function otherRaidReadiness(raid: ForeverRaid, character: CharacterRow | undefined, now: Date, includeGear: boolean): AgentReply {
  const lines = [
    `${raid.name} · Level ${raid.level} · ${raid.players} players`, raid.location,
    `${NO_ATTUNEMENT} (${ENTRY_UNVERIFIED}).`,
  ];
  if (!character) lines.push(choose);
  else {
    const details = character.details;
    lines.push(nameOf(character));
    if (details?.level != null && details.seenAt && fresh(details.seenAt, now)) {
      lines.push(`Saved level ${details.level} ${details.level < raid.level ? "is below" : "meets"} the stated level requirement. ${checkedAt(details.seenAt)}`);
    } else lines.push(`No recent level check is available. ${refresh}`);
    lines.push(lockoutAnswer(character, raid.name, raid.catalogName, now));
    if (includeGear) lines.push(repairSummary(character, now));
  }
  return reply(lines.join("\n"), [`https://everloot.app${RAID_PREP}`]);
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
    if (query === String(quest.id) && character.details?.faction) {
      const faction = character.details.faction;
      const steps = (attunementCatalog as readonly AttunementChain[])
        .filter((chain) => (!chain.start?.class || chain.start.class.toLowerCase() === character.details?.className.toLowerCase())
          && (!chain.start?.faction || chain.start.faction === faction))
        .flatMap((chain) => chain.routes.filter((route) => route.faction === faction || route.faction === "Both"))
        .flatMap((route) => route.steps.filter((step) => step.id === quest.id));
      if (steps.length === 1 && steps[0].instruction) lines.push(`  Everloot’s route for this quest: ${steps[0].instruction}`);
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

function recentMarketRows(character: CharacterRow, itemId: number, now: Date, prices: PricesFile | null | undefined) {
  if (!prices) return [];
  const faction = character.details?.faction;
  const realm = character.realm.trim().toLowerCase();
  return priceRows(prices, itemId).filter((row) => {
    if (row.realm !== realm || !row.house || (row.house !== faction && row.house !== "Neutral") || row.quantity <= 0) return false;
    const age = now.getTime() - Date.parse(`${row.day}T00:00:00Z`);
    return Number.isFinite(age) && age >= 0 && age < 2 * 86_400_000;
  });
}

function marketQuotes(character: CharacterRow, itemId: number, now: Date, prices: PricesFile | null | undefined): string[] {
  return recentMarketRows(character, itemId, now, prices).filter(({ min }) => min > 0)
    .map(({ house, day, min, quantity }) => `${house} AH from ${day}: ${gold(min)} lowest listed per unit (${quantity} observed across listings).`);
}

function stockAnswer(character: CharacterRow, item: number, activity: CharacterActivity | null | undefined, now: Date, prices: PricesFile | null | undefined): AgentReply {
  const lines = [`${nameOf(character)} · Item ${item}`];
  for (const [location, title] of [["bags", "Bags"], ["bank", "Bank"]] as const) {
    const capture = activity?.stock.find((entry) => entry.location === location);
    if (!capture || Date.parse(capture.capturedAt) > now.getTime()) {
      lines.push(`${title}: unknown. ${location === "bank" ? "Open the bank with inventory capture enabled, then /reload." : "Enable inventory capture, then /reload in game."}`);
      continue;
    }
    const count = capture.items.find(({ itemId }) => itemId === item)?.count ?? 0;
    lines.push(`${title}: ${count} · ${fresh(capture.capturedAt, now) ? "saved" : "last saved count"} ${capture.capturedAt}.`);
  }
  const quotes = marketQuotes(character, item, now, prices);
  lines.push(...(quotes.length ? quotes : ["No recent saved market quote for this item on the character’s auction houses."]));
  return reply(lines.join("\n"), [`https://everloot.app/database/items/${item}`]);
}

function ownedListingsAnswer(character: CharacterRow, capture: CharacterActivity["listings"], now: Date): AgentReply {
  const at = capture && new Date(capture.observedAt * 1000).toISOString();
  if (!capture || !at || !fresh(at, now)) {
    return reply(`${nameOf(character)} has no recent complete list of owned auctions. Open Blizzard’s Auctions tab with Everloot’s gold and auction capture enabled, then /reload and ask again.`);
  }
  const shown = capture.items.slice(0, 8);
  return reply([
    `${nameOf(character)} · Active listings at the last complete check`,
    `${at} · Visited the ${capture.visitedHouse} auction house.`,
    ...shown.map(({ itemId, name, quantity, buyout, seconds }) => {
      const end = seconds === undefined ? undefined : new Date((capture.observedAt + seconds) * 1000);
      const timer = !end ? "End time unavailable" : end <= now ? "Estimated end passed; check the Auctions tab" : `Estimated end ${end.toISOString()}`;
      return `• ${name ?? `Item ${itemId}`} ×${quantity} · ${buyout ? `${gold(buyout)} buyout for the lot` : buyout === 0 ? "No buyout" : "Buyout unknown"} · ${timer}`;
    }),
    ...(shown.length ? [] : ["WoW reported zero active listings at that check."]),
    ...(capture.items.length > shown.length ? [`Showing ${shown.length} of ${capture.items.length} lots.`] : []),
  ].join("\n"), [...new Set(shown.map(({ itemId }) => `https://everloot.app/database/items/${itemId}`))]);
}

function recentSales(activity: CharacterActivity | null | undefined, now: Date) {
  const end = Math.floor(now.getTime() / 1000);
  return (activity?.sales ?? []).filter(({ at }) => at <= end && at >= end - 7 * 86_400).sort((a, b) => b.at - a.at);
}

function salesAnswer(character: CharacterRow, activity: CharacterActivity | null | undefined, now: Date): AgentReply {
  const sales = recentSales(activity, now);
  if (!sales.length) return reply(`${nameOf(character)} has no paid auction receipts saved for the past 7 days. Open your mailbox, then /reload in game to save any new receipts.`);
  const shown = sales.slice(0, 8);
  const total = sales.reduce((sum, sale) => sum + sale.total, 0);
  return reply([
    `${nameOf(character)} · ${sales.length} recorded paid auction receipts over the past 7 days, ${gold(total)} in net proceeds.`,
    ...shown.map(({ itemId, name, count, total, at }) => `• ${name ?? (itemId ? `Item ${itemId}` : "Unnamed item")} ×${count} · ${gold(total)} · ${new Date(at * 1000).toISOString()}`),
    ...(shown.length < sales.length ? [`Showing the most recent ${shown.length}.`] : []),
    "Open Reports for the local ledger. Costs and unpaid auction notices are outside this total.",
  ].join("\n"), [...new Set(shown.flatMap(({ itemId }) => itemId ? [`https://everloot.app/database/items/${itemId}`] : []))]);
}

function sellingAnswer(character: CharacterRow, activity: CharacterActivity | null | undefined, now: Date, prices: PricesFile | null | undefined): AgentReply {
  const house = character.details?.faction;
  if (house !== "Alliance" && house !== "Horde") return reply(`${nameOf(character)} has no recorded faction for this market check. ${refresh}`);
  const sales = new Map<number, { units: number; total: number }>();
  for (const sale of recentSales(activity, now)) {
    if (sale.itemId === undefined) continue;
    const recent = sales.get(sale.itemId) ?? { units: 0, total: 0 };
    sales.set(sale.itemId, { units: recent.units + sale.count, total: recent.total + sale.total });
  }
  const quotes = new Map<number, ItemQuotes>();
  const rows = (activity?.recipes ?? []).flatMap((recipe) => {
    const sold = recipe.itemId && sales.get(recipe.itemId);
    if (!sold || !recipe.itemId || !recipe.reagents?.length || recipe.minimum === null) return [];
    for (const { itemId } of recipe.reagents) {
      if (quotes.has(itemId)) continue;
      const market = recentMarketRows(character, itemId, now, prices).find((row) => row.house === house && row.market !== null && row.market > 0);
      quotes.set(itemId, market ? { market: { unit: market.market, day: market.day } } : {});
    }
    const name = recipe.name ?? `Recipe ${recipe.recipeId}`;
    const { cost, parts } = evaluateCraft({ id: recipe.recipeId, name, product: null, output: null, reagents: recipe.reagents },
      quotes, { house, today: utcToday(now) });
    const netPerUnit = Math.floor(sold.total / sold.units);
    const profit = cost === null ? null : netPerUnit * recipe.minimum - cost;
    return [{ id: recipe.recipeId, name, itemId: recipe.itemId, cost, profit, sold: sold.units,
      dates: [...new Set(parts.flatMap(({ day }) => day ? [day] : []))].sort() }];
  });
  const candidates = rankCrafts(rows, { profitableOnly: true }).slice(0, 5);
  if (!candidates.length) return reply(`${nameOf(character)} has no learned craft with both a positive estimated margin and enough evidence. This check needs paid receipts from the past 7 days and recent ${house} reagent market values. Open professions and the mailbox, refresh Desktop prices, then /reload in game.`);
  return reply([
    `${nameOf(character)} · Known crafts with paid sales in the past 7 days`,
    ...candidates.map((row) => `• ${row.name} · ${gold(row.profit)} estimated margin per craft · ${row.sold} units sold · ${house} reagent values dated ${row.dates.join(", ")}`),
    "Estimates use the saved minimum yield, your average paid proceeds, and the cost of replacing every reagent. Check the recipe’s current availability and listings before spending gold.",
  ].join("\n"), [...new Set(candidates.map(({ itemId }) => `https://everloot.app/database/items/${itemId}`))]);
}

function farmingAnswer(character: CharacterRow, activity: CharacterActivity | null | undefined, now: Date, compare: boolean): AgentReply {
  const saved = (activity?.farms ?? []).filter(({ endedAt }) => Date.parse(endedAt) <= now.getTime());
  const session = saved.sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))[0];
  if (!session) return reply(`${nameOf(character)} has no finished farming session recorded for this character. In game, use /everloot gph start, then /everloot gph stop and /reload to save it.`);
  if (compare) {
    const zones = new Map<string, { sessions: number; seconds: number; copper: number }>();
    const recent = saved.filter(({ endedAt }) => now.getTime() - Date.parse(endedAt) <= 7 * 86_400_000);
    for (const sample of recent) {
      if (!sample.singleZone || !sample.zone) continue;
      const tally = zones.get(sample.zone) ?? { sessions: 0, seconds: 0, copper: 0 };
      zones.set(sample.zone, { sessions: tally.sessions + 1, seconds: tally.seconds + sample.seconds, copper: tally.copper + sample.coin + sample.itemValue });
    }
    const rows = [...zones].map(([zone, row]) => ({ zone, ...row, rate: Math.floor(row.copper * 3600 / row.seconds) })).sort((a, b) => b.rate - a.rate);
    return reply([
      `${nameOf(character)} · Farming by zone over the past 7 days`,
      ...(rows.length ? rows.slice(0, 8).map((row) => `• ${row.zone} · ${gold(row.rate)} per hour estimated · ${row.sessions} ${row.sessions === 1 ? "session" : "sessions"}, ${Math.floor(row.seconds / 60)} min ${row.seconds % 60} s active.`)
        : ["No recent finished sessions could be attributed to a single zone."]),
      "Counts recorded coin and the loot valuation from each session. Sessions that span multiple zones are outside the comparison.",
    ].join("\n"));
  }
  const { coin, itemValue, seconds, zone, endedAt } = session;
  const perHour = Math.floor((coin + itemValue) * 3600 / seconds);
  return reply([
    `${nameOf(character)} · ${zone ?? "Zone unavailable"} · last finished session, ${endedAt}`,
    `${Math.floor(seconds / 60)} min ${seconds % 60} s active · ${gold(perHour)} per hour estimated.`,
    `Coin from loot and quests: ${gold(coin)}. Loot value estimated at session end: ${gold(itemValue)}.`,
    "Loot value uses the sources available at the time. Auction proceeds and vendor sales are outside the estimate.",
  ].join("\n"));
}

async function goldAnswer(character: CharacterRow, now: Date, live?: CharacterAnswers["liveGold"]): Promise<AgentReply> {
  const saved = character.history.at(-1);
  const balance = saved && Date.parse(saved.at) <= now.getTime() ? saved : undefined;
  const observed = character.id.startsWith("key:") ? await live?.() : null;
  if (observed && character.id === `key:${observed.key}` && (!balance || Date.parse(observed.capturedAt) > Date.parse(balance.at))) {
    return reply(`${nameOf(character)} had ${gold(observed.copper)} at ${observed.capturedAt}, from Everloot’s local game log feed.`);
  }
  if (!balance) return reply(`${nameOf(character)} has no dated gold balance saved. ${refresh}`);
  return reply(`${nameOf(character)} had ${gold(balance.copper)} at the last saved gold observation, ${balance.at}. Open Characters for the balance history and Reports for the local ledger.`);
}

function sourcesAnswer(character: CharacterRow): AgentReply {
  const details = character.details;
  const sources = [
    ["Character details", details?.seenAt], ["Stats", details?.statsAt], ["Gold", character.history.at(-1)?.at],
    ["Quest objectives", details?.questLog?.capturedAt], ["Equipment condition", details?.equipmentCondition?.capturedAt],
    ["Lockouts", character.progression?.lockoutsCapturedAt], ["Fire resistance", details?.fireResistance?.capturedAt],
    ["Bags", details?.inventory.find(({ location }) => location === "bags")?.capturedAt],
    ["Bank", details?.inventory.find(({ location }) => location === "bank")?.capturedAt],
  ];
  return reply([nameOf(character), "Last known observations from this character’s Everloot save",
    ...sources.map(([name, at]) => `• ${name} · ${at ?? "No capture"}`),
    "The game saves on logout or /reload. Bank counts also need an opened bank and inventory capture enabled.",
  ].join("\n"));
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
  const realmPath = realmSlugOf(character.realm);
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
    lines.push(...marketQuotes(character, itemId, now, prices).map((line) => `  ${line}`));
    sources.push(`https://everloot.app/tools/auctions/${encodeURIComponent(realmPath)}/${itemId}`);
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
  if (intent.kind === "raid") return otherRaidReadiness(intent.raid, selected, now, true);
  if (intent.kind === "all-raids") {
    const answers = [raidAccess("Am I ready for Onyxia?", selected, now),
      ...FOREVER_RAIDS.map((raid) => otherRaidReadiness(raid, selected, now, false))];
    return reply(answers.map(({ text }) => text).join("\n\n"), [...new Set(answers.flatMap(({ sources }) => sources))]);
  }
  if (!selected) return reply(choose);
  if (intent.kind === "quests") return questProgress(intent, selected, now);
  if (intent.kind === "repairs") return reply(`${nameOf(selected)}\n${repairSummary(selected, now)}`);
  if (intent.kind === "craft") return craftingPlan(intent, selected, now, data);
  if (intent.kind === "stock") {
    const resolved = typeof intent.item === "number" ? { id: intent.item } : await data.resolveItem?.(intent.item);
    if (!resolved || !("id" in resolved) || resolved.id > 2_000_000_000) {
      return reply("I couldn’t resolve a single item. Use the item’s exact name or the item ID from its Everloot database page.");
    }
    return stockAnswer(selected, resolved.id, data.activity?.(selected.id), now, data.prices?.());
  }
  if (intent.kind === "sales") return salesAnswer(selected, data.activity?.(selected.id), now);
  if (intent.kind === "listings") return ownedListingsAnswer(selected, data.activity?.(selected.id)?.listings, now);
  if (intent.kind === "sell-crafts") return sellingAnswer(selected, data.activity?.(selected.id), now, data.prices?.());
  if (intent.kind === "farm") return farmingAnswer(selected, data.activity?.(selected.id), now, intent.compare);
  if (intent.kind === "gold") return goldAnswer(selected, now, data.liveGold);
  if (intent.kind === "sources") return sourcesAnswer(selected);
  if (intent.kind === "travel") {
    const place = data.activity?.(selected.id)?.travel?.[intent.field];
    const label = intent.field === "zone" ? "Last recorded zone" : "Last recorded hearthstone bind";
    return reply(`${nameOf(selected)} · ${label}: ${place ?? `unavailable. ${refresh}`}`, place ? ["https://everloot.app/map"] : []);
  }
  return compareGear(intent, selected, now);
}
