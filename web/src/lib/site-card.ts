import { loadWikiEntityNames, shownNpcName } from "./wiki-entity-names";
import type { TooltipType } from "@everloot/protocol";
import { agreedNpc, npcPage, npcTraits, questPage, questTraits, vendorPage, type NpcRank, type NpcReaction } from "@kb/world-pages";
import { loadWorldFacts } from "./rollup-compute";
import { loadStoredAggregates } from "./aggregate-store";
import { categoryOf } from "@kb/item-taxonomy";
import { loadSiteAssets, PRIVATE_MALFORMED, PRIVATE_UNREACHABLE, readItemSetNames, readItemTips, readQuestNames, readSpellNames, tipLabel } from "./game-assets";
import { CLIENT_LABEL } from "@kb/edges";
import { CLIENT_ACHIEVEMENTS } from "@/data/game-data/client-achievements";
import { CLIENT_QUEST_LINES } from "@/data/game-data/client-quest-lines";
import { currencyEntries, mountEntries, petEntries } from "./collectibles";
import { factionInFiles, isDevelopmentAchievement, loadCatalog, pointsText, titleDisplayName } from "./completion-lists";
import { instanceRows, levelLabel } from "./instances";
import { itemSet, itemSetOf, SET_BONUS_UNKNOWN, setBonusText } from "./item-sets";
import { bossEntry } from "./bosses";
import { zonePlaces } from "./places";
import { holidayEntries, lastsLabel, petFamilyEntries, startLabel } from "./world-events";
import { creatureLevels, placedEntrances, zoneByMapId, zoneContents, type ZoneFaction } from "./zones";
import { WORLD_MAP } from "./world-map";
import { withReported } from "./item-names";
import { loadCardFacts, loadListNames } from "./item-view";
import { itemTooltip } from "./item-tooltip";
import { taughtItemId } from "./recipe-catalog";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { CLIENT_TAXONOMY, NAME_FROM, shownItemName } from "./items";
import { CLIENT_EDGES } from "@kb/client-layer-file";
import { loadSpellTalents } from "./talents/spell-talents";
import { pinLink } from "./world-map";
import { assetsBaseUrl } from "./talents/assets";
import { loadTooltip, NO_QUEST_TITLE } from "./tooltip";
import { loadObjectFacts, OBJECT_KIND_LABELS, objectTraits, skillRangeText } from "./objects";
import { SIDE_LABEL, questTypeLabel } from "./world-lists";
import { durationText, schoolNames, spellNumbers, spellRanks, tooltipRows } from "./spell-card";
import { PAIR } from "./tip-line";
import { categoryPath } from "./achievement-categories";
import { isLatinName, unnamed } from "./unnamed";

/** A zone's side in words, as the zone page's header shows it. */
const TERRITORY: Record<ZoneFaction, string> = { alliance: "Alliance territory", horde: "Horde territory", contested: "Contested territory" };

/**
 * The hover card on the site's own links to an item, NPC, quest, object, spell or vendor page (GET /card/<type>/<id>).
 * It shows what the page's own box shows, under the page's rules: an item's game file tooltip where its page
 * shows it (players reported it, or its name shows under the item name rule), a quest's Warcraft Wiki title
 * where its page shows one, and where a shown name comes from, which the lists used to say in a `title`.
 * Pages only, like the names it reads: the embeddable card (/api/tooltip) keeps the three-install rule.
 *
 * A 200 is kept an hour at the edge, so it is a whole card or nothing: any read that failed (the players' uploads or
 * aggregates, the names, the asset manifest, the private item files, the quest titles) makes the card a 503, never
 * a card missing what that read holds. A 404 is only for an id no page shows.
 */
export type SiteCardType = TooltipType | "spell" | "vendor" | EntryCardType;

/**
 * The pages built on the game files' lists, each with a card: its name as the page shows it, the art its header
 * shows, and a few of its facts. Achievements, factions, titles and quest chains also read the completion rollup, as
 * their pages do, and dungeons and raids the cron's stored view; the rest are the committed game data alone.
 */
export const ENTRY_CARD_TYPES = ["achievement", "faction", "title", "chain", "zone", "instance", "item-set", "mount", "pet", "currency", "holiday", "family", "boss"] as const;
export type EntryCardType = (typeof ENTRY_CARD_TYPES)[number];
export const isEntryCardType = (v: unknown): v is EntryCardType => (ENTRY_CARD_TYPES as readonly unknown[]).includes(v);

export interface SiteCard {
  type: SiteCardType;
  id: number;
  title: string;
  /** The game's quality (0 poor to 5 legendary) for an item whose name is shown; null otherwise. */
  quality: number | null;
  /** The name's colour where the client layer gives no quality: the tooltip's or the matched name's. */
  color: string | null;
  icon: string | null;
  lines: string[];
  /** Why the lines hold `[?]`, apart from the lines so the card can draw them as a footnote; absent without any. */
  notes?: string[];
  /** An item's reported numbers in one line, each number's installs, date and build behind it; absent without any. */
  evidence?: { summary: string; lines: string[] };
  /** Where the name and the game file lines come from, one short line; null when there is nothing to say. */
  foot: string | null;
}

export type SiteCardResult = { status: 200; body: SiteCard } | { status: 404 | 503; error: string };

const NOT_FOUND = "No card: no such page, or players have not reported it yet.";
/** The line on a quest card that nothing names yet. */
const NO_QUEST_NAME = "Name not reported yet";
const UNREACHABLE = "Storage is unavailable. The card is unrecorded, not empty.";
const UNAVAILABLE = { status: 503, error: UNREACHABLE } as const;
const join = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ") || null;

/** A card with no game file art: an NPC, a quest or an object, as the embeddable card has it. */
const plain = (type: SiteCardType, id: number, title: string, lines: string[], foot: string | null = null): SiteCardResult =>
  ({ status: 200, body: { type, id, title, quality: null, color: null, icon: null, lines, foot } });

export async function loadSiteCard(type: SiteCardType, id: number): Promise<SiteCardResult> {
  if (isEntryCardType(type)) {
    try { return await entryCard(type, id); }
    catch { return UNAVAILABLE; }
  }
  if (type === "spell" || type === "vendor") {
    try { return await (type === "spell" ? spellCard(id) : vendorCard(id)); }
    catch { return UNAVAILABLE; }
  }
  if (type === "item") return itemCard(id);
  const card = await worldCard(type, id);
  if (card.status !== 200) return card;
  // What the page's header leads with, above what the embeddable card says; a failed read is a 503, never a card without it.
  const lead = await leadLines(type, id);
  if (lead === null) return UNAVAILABLE;
  // The quest's level is in the lead line now.
  const rest = type === "quest" && lead.length ? card.body.lines.filter((l) => !/^Level \d+$/.test(l)) : card.body.lines;
  return { status: 200, body: { ...card.body, lines: [...lead, ...rest] } };
}

/** `UnitClassification` and the reaction in words, as the NPC page shows them. */
const RANK_LABELS: Record<NpcRank, string> = { normal: "Normal", elite: "Elite", rare: "Rare", rare_elite: "Rare elite", boss: "Boss" };
const REACTION_LABELS: Record<NpcReaction, string> = { friendly: "Friendly", neutral: "Neutral", hostile: "Hostile" };
const dotted = (parts: (string | null | undefined | false | 0)[]) => kept(parts).join(PAIR) || null;

/**
 * The facts an NPC, quest or object page's header leads with, each under the page's own rule (3 installs agree): an
 * NPC's level, rank (unless normal), type, reaction and zone; a quest's level, side, type, category and its giver's
 * zone; an object's kind, zones and the skill players had. Null when the facts could not be read.
 */
async function leadLines(type: TooltipType, id: number): Promise<string[] | null> {
  if (type === "object") {
    const facts = await loadObjectFacts();
    if (facts.unreachable) return null;
    const traits = objectTraits(facts, id).get(id);
    if (!traits) return [];
    return kept([
      dotted([traits.kind && OBJECT_KIND_LABELS[traits.kind], traits.zones.map((z) => z.name).join(", ")]),
      traits.skill && `Players' skill: ${skillRangeText(traits.skill)}`,
    ]);
  }
  const facts = await loadWorldFacts();
  if (facts.unreachable) return null;
  if (type === "npc") {
    const traits = agreedNpc(id, facts) ?? npcTraits([]);
    const pin = npcPage(id, facts).pins[0];
    const zone = pin ? zoneByMapId(pin.mapId) : undefined;
    return kept([
      dotted([traits.level !== null && `Level ${traits.level}`, traits.rank && traits.rank !== "normal" && RANK_LABELS[traits.rank], traits.creatureType]),
      dotted([traits.reaction && REACTION_LABELS[traits.reaction], zone?.name]),
    ]);
  }
  if (type === "quest") {
    const page = questPage(id, facts);
    const traits = questTraits(facts.quests.filter((r) => r.questId === id && r.installId.trim()), facts);
    const pin = page.giverNpcId === null ? undefined : npcPage(page.giverNpcId, facts).pins.find((p) => pinLink(p.mapId, p.x, p.y));
    const zone = pin ? zoneByMapId(pin.mapId) : undefined;
    return kept([
      dotted([page.level !== null && `Level ${page.level}`, traits.side && SIDE_LABEL[traits.side], questTypeLabel(traits), traits.category]),
      // A category that is the zone's name already says where.
      zone && zone.name !== traits.category && `Zone: ${zone.name}`,
    ]);
  }
  return [];
}

/** An NPC, quest or object card: what the embeddable card says, with the page's names where players agree on none. */
async function worldCard(type: TooltipType, id: number): Promise<SiteCardResult> {
  const result = await loadTooltip(type, id);
  // Storage down: the players' facts are unread, so no wiki title stands in for them.
  if (result.status === 503) return result;
  // A quest players agree on no title for: the quest page shows the Warcraft Wiki's, for a quest the game files list.
  if (type === "npc" && (result.status !== 200 || result.body.lines.some((l) => l.startsWith("No agreed name")))) {
    const wiki = await loadWikiEntityNames("npc");
    const facts = await loadWorldFacts();
    if (facts.unreachable) return UNAVAILABLE;
    const name = shownNpcName(id, facts, wiki).name;
    if (name) return plain(type, id, name, result.status === 200 ? result.body.lines.filter((l) => !l.startsWith("No agreed name")) : [], NAME_FROM.wiki);
  }
  // The drop lists leave out a name from a client in another language, so the card over them does too.
  if ((type === "npc" || type === "object") && result.status === 200 && !isLatinName(result.body.title)) {
    return plain(type, id, unnamed(type, id), result.body.lines);
  }
  const agreedTitle = result.status === 200 && !result.body.lines.includes(NO_QUEST_TITLE);
  if (type === "quest" && !agreedTitle) {
    const names = await readQuestNames(CLIENT_LAYER.build.version);
    if (names === PRIVATE_UNREACHABLE) return UNAVAILABLE;
    const wiki = names?.names.get(id)?.name;
    if (wiki) return plain(type, id, wiki, result.status === 200 ? result.body.lines.filter((l) => l !== NO_QUEST_TITLE) : [], NAME_FROM.wiki);
    // A quest whose page shows (an install reported it) but which nothing names yet: a small card with the id, that the
    // name is missing, and the quest line the game files put it in. Nothing an install reported shows before 3 agree.
    if (result.status === 404) {
      const facts = await loadWorldFacts();
      if (facts.unreachable) return UNAVAILABLE;
      if (facts.quests.some((r) => r.questId === id)) {
        const chain = CLIENT_QUEST_LINES.questLines.find((c) => c.questIds.includes(id));
        return plain(type, id, unnamed("quest", id), kept([NO_QUEST_NAME, chain && `Chain: ${chain.name}`]));
      }
    }
  }
  return result.status === 200 ? plain(type, id, result.body.title, result.body.lines) : result;
}

async function spellCard(id: number): Promise<SiteCardResult> {
  const [assets, names, set, talents] = await Promise.all([
    loadSiteAssets(), readSpellNames(CLIENT_LAYER.build.version), loadStoredAggregates({ strict: true }), loadSpellTalents(),
  ]);
  // A configured catalog that cannot be read must not turn into a cached, incomplete card.
  if (names === PRIVATE_UNREACHABLE || names === PRIVATE_MALFORMED || !assets || !set) return UNAVAILABLE;
  const tip = assets?.spellTips.get(id);
  const wiki = await loadWikiEntityNames("spell");
  const name = names?.names.get(id) || tip?.name || wiki?.names.get(id)?.name;
  const related = [...set.edges, ...CLIENT_EDGES].some((edge) =>
    (edge.fromKind === "spell" && edge.fromId === id) || (edge.toKind === "spell" && edge.toId === id));
  if (names !== null && name === undefined && !tip && !related && !talents.get(id)?.length) return { status: 404, error: NOT_FOUND };
  const title = name ?? tip?.name ?? unnamed("spell", id);
  // As the spell page's box: the rank, cost and range, cast time and cooldown, the text, then school and duration.
  const numbers = spellNumbers(id);
  const ranks = spellRanks(id);
  const schools = schoolNames(numbers?.school);
  const duration = durationText(numbers?.durationMs);
  return {
    status: 200,
    body: {
      type: "spell", id, title, quality: null, color: null, icon: assets?.spellIcons.get(id) ?? null,
      lines: kept([
        ranks.length > 1 && `Rank ${ranks.indexOf(id) + 1}`,
        ...(numbers ? tooltipRows(numbers).map((r) => kept([r.left, r.right]).join(PAIR)) : []),
        tip?.text || "No text for this spell in the client files.",
        schools.length > 0 && `School: ${schools.join(", ")}`,
        duration && `Duration: ${duration}`,
      ]),
      foot: join([!names?.names.get(id) && !tip?.name && wiki?.names.has(id) ? NAME_FROM.wiki : null, tipLabel(assets!)]),
    },
  };
}

async function vendorCard(id: number): Promise<SiteCardResult> {
  // Read only the cron's stored view. loadWorldFacts can replay the full corpus on a miss.
  const set = await loadStoredAggregates({ strict: true });
  if (!set) return UNAVAILABLE;
  const npc = npcPage(id, set.world);
  if (!set.world.vendors.some((row) => row.vendorNpcId === id)) return { status: 404, error: NOT_FOUND };
  const places = npc.pins.filter((pin) => pinLink(pin.mapId, pin.x, pin.y)).length;
  const goods = vendorPage(id, set.world).offers.length;
  return plain("vendor", id, npc.name ?? unnamed("vendor", id), [
    places ? `Seen on ${places} ${places === 1 ? "map" : "maps"}, agreed by 3 or more installs.` : "No agreed position. A pin needs 3 installs on the same map.",
    goods ? `${goods} ${goods === 1 ? "price" : "prices"}, agreed by 3 or more installs.` : "No agreed goods yet. An item shows once 3 installs see it for sale.",
  ]);
}

async function itemCard(id: number): Promise<SiteCardResult> {
  // The cron's stored item view (lib/item-view.ts), the same names the item page shows, so a card never replays or
  // downloads the whole corpus; the view's absence falls back to that.
  const shown = await loadListNames();
  // Unread uploads or names: whether a page shows this id, and under what name, is unknown.
  if (shown.unreachable || shown.degraded) return UNAVAILABLE;
  // The item page's test for its game file box; any other id may be unreleased content.
  if (!shown.showsTip(id)) return { status: 404, error: NOT_FOUND };
  // A recipe's taught item, under the same gate as its own card: one no page shows is never read.
  const taughtId = taughtItemId(id);
  const taught = taughtId !== null && shown.showsTip(taughtId) ? taughtId : null;
  // As the item page's box: the numbers 3 installs agree on, with their installs, build and date.
  const manifest = loadSiteAssets();
  const [files, reported, taughtReported] = await Promise.all([
    manifest.then((assets) => (assets || !assetsBaseUrl() ? readItemTips(assets, taught === null ? [id] : [id, taught]) : null)),
    loadCardFacts(id),
    taught === null ? null : loadCardFacts(taught),
  ]);
  // A manifest that did not load (with its URL set), a private file that could not be read or is broken, or the aggregates.
  if (!files || files.unreachable || files.degraded || reported.unreachable || taughtReported?.unreachable) return UNAVAILABLE;
  const filesTip = files.tips.get(id);
  const tip = filesTip && withReported(filesTip, reported);
  const taughtFiles = taught === null ? undefined : files.tips.get(taught);
  const taughtTip = taughtFiles && taughtReported ? withReported(taughtFiles, taughtReported) : undefined;
  const name = shownItemName(id, shown.agreed, shown.matched?.names, tip);
  // The set's pieces and bonuses, as the item page's box shows them; the bonus wording is in the manifest read above.
  const set = tip ? itemSetOf(id) : undefined;
  const spellTips = set?.bonuses.length ? (await manifest)?.spellTips : undefined;
  // As the item page's box (lib/item-tooltip.ts): one builder for both, so they never drift.
  const { card } = itemTooltip({
    id, tip, name, category: categoryOf(CLIENT_TAXONOMY, id), namesQuality: shown.matched?.names.get(id)?.quality, icon: files.icons.get(id) ?? null,
    set: set && {
      ...set,
      pieceName: (item) => shownItemName(item, shown.agreed, shown.matched?.names)?.name,
      spellName: (spell) => setBonusText(spellTips?.get(spell)),
    },
    taught: taught === null ? undefined : {
      id: taught, tip: taughtTip, name: shownItemName(taught, shown.agreed, shown.matched?.names, taughtTip),
      category: categoryOf(CLIENT_TAXONOMY, taught), namesQuality: shown.matched?.names.get(taught)?.quality,
    },
  });
  return { status: 200, body: { type: "item", id, ...card } };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** The foot of a card whose page says the entry is the game files' own; a confirmed entry's page says players reported it. */
const filesFoot = (confirmed: boolean) => (confirmed ? "As three installs reported it" : CLIENT_LABEL);
const kept = (parts: (string | null | undefined | false | 0)[]) => parts.filter((p): p is string => Boolean(p));
const NO_CARD = { status: 404, error: NOT_FOUND } as const;
type Assets = NonNullable<Awaited<ReturnType<typeof loadSiteAssets>>>;

/** The art a page's header shows, by id, from the manifest; a manifest that did not load with its URL set is a failed read. */
async function art(from: (assets: Assets) => string | undefined): Promise<string | null | typeof UNAVAILABLE> {
  const assets = await loadSiteAssets();
  if (!assets) return assetsBaseUrl() ? UNAVAILABLE : null;
  return from(assets) ?? null;
}

const failed = (icon: string | null | typeof UNAVAILABLE): icon is typeof UNAVAILABLE => typeof icon === "object" && icon !== null;

/** A card of one of the game-file entry pages, under that page's rules: a 404 where the page is a 404. */
async function entryCard(type: EntryCardType, id: number): Promise<SiteCardResult> {
  const card = (title: string, lines: string[], foot: string | null, icon: string | null = null): SiteCardResult =>
    ({ status: 200, body: { type, id, title, quality: null, color: null, icon, lines, foot } });

  switch (type) {
    case "achievement": case "faction": case "title": case "chain": {
      // The pages read the completion rollup to say whether three installs confirmed the entry, and under what name.
      const catalog = await loadCatalog();
      if (!catalog?.confirmations) return UNAVAILABLE;
      if (type === "achievement") {
        const listed = catalog.achievements.find((a) => a.achievementId === id);
        const files = CLIENT_ACHIEVEMENTS.achievements[String(id)];
        if ((!listed && !files) || isDevelopmentAchievement(id, files?.title ?? listed?.name)) return NO_CARD;
        const entry = listed?.confirmed ? listed : null;
        const points = entry?.points ?? files?.points ?? null;
        const criteria = entry ? entry.criteriaCount : files?.criteria.length ?? null;
        // The page's category path (a category players reported wins, the files' path only while it ends there), its
        // side, the files' text where its box shows it (an unconfirmed entry), then points and criteria; its header's icon.
        const filesPath = categoryPath(files?.category);
        const path = !entry || filesPath.at(-1)?.name === entry.category ? filesPath.map((s) => s.name) : [];
        const icon = files ? await art((a) => a.achievementIcons?.get(id)) : null;
        if (failed(icon)) return icon;
        return card(listed?.name ?? files!.title, kept([
          path.length ? path.join(" › ") : entry?.category,
          files?.faction && `${files.faction} only`,
          !entry && files?.description,
          points !== null && pointsText(points),
          criteria !== null && criteria > 0 && plural(criteria, "criterion", "criteria"),
        ]), filesFoot(Boolean(entry)), icon);
      }
      if (type === "faction") {
        const entry = catalog.factions.find((f) => f.factionId === id);
        if (!entry) return NO_CARD;
        const files = factionInFiles(id);
        return card(entry.name, kept([
          files?.parent?.name ?? entry.header, entry.major && "Major faction", files?.header && "A header of the reputation pane",
        ]), filesFoot(entry.confirmed));
      }
      if (type === "title") {
        const entry = catalog.titles.find((t) => t.titleId === id);
        return entry ? card(titleDisplayName(entry.name), ["Character title"], filesFoot(entry.confirmed)) : NO_CARD;
      }
      const entry = catalog.chains.find((c) => c.questLineId === id);
      if (!entry) return NO_CARD;
      const count = entry.questIds.length;
      return card(entry.name, [entry.truncated ? `More than ${plural(count, "quest")}` : plural(count, "quest")], filesFoot(entry.confirmed));
    }
    case "zone": {
      // Released zones only: a held-back zone has no page.
      const zone = zoneByMapId(id);
      if (!zone) return NO_CARD;
      // The creature levels 3 installs agree on, as the zone page's header gives them, from the cron's stored view.
      const set = await loadStoredAggregates({ strict: true });
      if (!set) return UNAVAILABLE;
      const levels = creatureLevels((zoneContents(set.world).get(id)?.npcs ?? []).filter((n) => !n.vendor));
      const places = zonePlaces(id);
      const named = places ? places.pois.length + places.subzones.length : 0;
      const entrances = placedEntrances(WORLD_MAP).filter((e) => e.zone?.mapId === id).length;
      return card(zone.name, kept([
        `Zone in ${zone.continentName}`,
        zone.faction && TERRITORY[zone.faction],
        levels && `Creatures ${levels.min === levels.max ? levels.min : `${levels.min}–${levels.max}`} (agreed NPC levels)`,
        named > 0 && `${plural(named, "named place")} in the game files`,
        entrances > 0 && plural(entrances, "dungeon or raid entrance", "dungeon and raid entrances"),
      ]), null);
    }
    case "instance": {
      // The cron's stored view, as the vendor card reads it: the names and kinds 3 installs agree on beside the files'.
      const set = await loadStoredAggregates({ strict: true });
      if (!set) return UNAVAILABLE;
      const asOf = set.dataAsOf && Number.isFinite(Date.parse(set.dataAsOf)) ? new Date(set.dataAsOf) : undefined;
      const row = instanceRows({ instances: set.instances, ...(asOf ? { asOf } : {}) }).get(id);
      if (!row) return NO_CARD;
      const level = levelLabel(row.level);
      const entrance = row.confirmed[0]?.zoneName ?? row.files[0]?.zoneName;
      return card(row.name ?? unnamed("instance", id), kept([
        `${row.raid === null ? "Instance" : row.raid ? "Raid" : "Dungeon"}${level ? `, level ${level}` : ""}`,
        row.encounters.length > 0 && `${plural(row.encounters.length, "boss", "bosses")} in the game files`,
        entrance && `Entrance in ${entrance}`,
      ]), null);
    }
    case "boss": {
      // The cron's stored view, as the instance card reads it: a name 3 installs agree on beside the files'.
      const set = await loadStoredAggregates({ strict: true });
      if (!set) return UNAVAILABLE;
      const asOf = set.dataAsOf && Number.isFinite(Date.parse(set.dataAsOf)) ? new Date(set.dataAsOf) : undefined;
      const boss = bossEntry(id, instanceRows({ instances: set.instances, ...(asOf ? { asOf } : {}) }));
      if (!boss) return NO_CARD;
      const kind = boss.instance.raid === null ? "Boss" : boss.instance.raid ? "Raid boss" : "Dungeon boss";
      const instance = boss.instance.name ?? unnamed("instance", boss.instance.instanceMapId);
      return card(boss.name, kept([
        kind,
        boss.order === null ? instance : `${instance}, boss ${boss.order} of ${boss.total}`,
        boss.row.boss && `${plural(boss.row.boss.kills, "kill")} reported`,
      ]), boss.filesName ? CLIENT_LABEL : null);
    }
    case "item-set": {
      const set = itemSet(id);
      if (!set) return NO_CARD;
      // The set name and the bonus wording are the files', as on the set page; a failed read is never a card without them.
      const [names, assets] = await Promise.all([readItemSetNames(CLIENT_LAYER.build.version), set.bonuses.length ? loadSiteAssets() : null]);
      if (names === PRIVATE_UNREACHABLE || names === PRIVATE_MALFORMED || (set.bonuses.length && !assets && assetsBaseUrl())) return UNAVAILABLE;
      return card(names?.names.get(id) ?? unnamed("itemSet", id), [
        plural(set.items.length, "piece"),
        ...set.bonuses.map(([count, spell]) => `(${count}) Set: ${setBonusText(assets?.spellTips?.get(spell)) ?? SET_BONUS_UNKNOWN}`),
      ], CLIENT_LABEL);
    }
    case "mount": {
      const mount = mountEntries()?.find((m) => m.id === id);
      if (!mount) return NO_CARD;
      const icon = await art((a) => a.spellIcons.get(mount.spellId));
      if (failed(icon)) return icon;
      // Whether 3 installs confirm a mount is read from the whole corpus, which a card never reads: the card says neither.
      return card(mount.name, kept(["Mount", mount.ridingSkill && `Requires Riding (${mount.ridingSkill})`]), null, icon);
    }
    case "pet": {
      const pet = petEntries()?.find((p) => p.id === id);
      if (!pet) return NO_CARD;
      const icon = await art((a) => a.petIcons.get(id));
      return failed(icon) ? icon : card(pet.name, ["Companion pet"], CLIENT_LABEL, icon);
    }
    case "currency": {
      const currency = currencyEntries()?.find((c) => c.id === id);
      if (!currency) return NO_CARD;
      const icon = await art((a) => a.currencyIcons.get(id));
      if (failed(icon)) return icon;
      return card(currency.name, kept([currency.description, currency.max && `Maximum: ${currency.max.toLocaleString("en-US")}`, currency.category]), CLIENT_LABEL, icon);
    }
    case "holiday": {
      const holiday = holidayEntries()?.find((h) => h.id === id);
      if (!holiday) return NO_CARD;
      const lasts = lastsLabel(holiday.hours);
      return card(holiday.name, kept([holiday.starts[0] && startLabel(holiday.starts[0]), lasts && `Lasts ${lasts}`]), CLIENT_LABEL);
    }
    case "family": {
      const family = petFamilyEntries()?.find((f) => f.id === id);
      if (!family) return NO_CARD;
      const icon = await art((a) => a.familyIcons.get(id));
      return failed(icon) ? icon : card(family.name, ["Hunter pet family", `${plural(family.spellIds.length, "spell")} on its skill line`], CLIENT_LABEL, icon);
    }
  }
}
