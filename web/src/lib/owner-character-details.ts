import { z } from "zod";
import { equipmentConditionSlots } from "@everloot/protocol/private-sync";
import attunements from "../../../addon/data/attunements.json";
import { gearNumbersNote, trustedNumbers } from "./armory-file-levels";
import { evaluateAttunement, type AttunementChain } from "./attunements";
import { ownBossKills } from "./boss-kill-sync-store";
import { ownCharacterArmory, type CharacterArmory } from "./character-armory";
import { activeLockouts, factSections, type FactSections } from "./character-facts";
import { loadFactNames } from "./character-facts-names";
import { ownerProgressPreview } from "./owner-progression-preview";
import { privateSyncOn } from "./private-sync";
import { ownCharacterFacts, ownSyncedLink, type OwnCategory, type OwnSyncedLink } from "./private-sync-store";
import { validId } from "./saved-builds";

const captureTime = z.string().datetime({ offset: true });
const gameId = z.number().int().positive().max(2_000_000_000);
const raidAndDungeonChains = (attunements as readonly AttunementChain[]).filter(({ kind }) => kind !== "class");
const bossHistory = z.object({
  capturedAt: captureTime,
  kills: z.array(z.object({
    encounterId: gameId, instanceMapId: gameId, difficulty: z.number().int().min(0).max(1000),
    firstKillAt: captureTime, lastKillAt: captureTime, killCount: gameId,
  })).max(2_000),
});

interface OwnerCharacterSources {
  link: OwnSyncedLink;
  categories: OwnCategory[];
  armory: CharacterArmory | null;
  sections: FactSections;
  bossKills: z.infer<typeof bossHistory> | null;
}

export function ownerRaidCapture(categories: readonly OwnCategory[], now: Date) {
  const raid = categories.find(({ category, consented }) => category === "raids" && consented)?.fact;
  const rows = raid ? activeLockouts(raid.data, now) : null;
  return raid && rows ? { capturedAt: raid.capturedAt, rows } : null;
}

export function ownerEquipmentCondition(categories: readonly OwnCategory[]) {
  const fact = categories.find(({ category, consented }) => category === "equipment_condition" && consented)?.fact;
  if (!fact) return null;
  const parsed = equipmentConditionSlots.safeParse(fact.data.slots);
  return parsed.success ? { source: "addon" as const, capturedAt: fact.capturedAt, slots: parsed.data } : null;
}

export function scoreOwnerProgress(sources: OwnerCharacterSources, now: Date) {
  const { armory, link } = sources;
  const quests = armory?.character.details?.quests;
  const faction = armory?.character.faction ?? link.faction;
  const eligibleSteps = raidAndDungeonChains.flatMap((chain) => {
    const summary = evaluateAttunement(chain, faction, quests, now.getTime() / 1_000, armory?.character.level ?? link.level);
    return summary.upcoming ? [] : summary.steps.map(({ step }) => step.id);
  });
  return ownerProgressPreview(sources.bossKills, quests, eligibleSteps, ownerRaidCapture(sources.categories, now));
}

/** Shared server-side reads for the owner page and the owner's API. A frozen link never reads attached data. */
export async function readOwnerCharacterSources(userId: string, linkId: string): Promise<OwnerCharacterSources | null> {
  if (!privateSyncOn() || !validId(linkId)) return null;
  const link = await ownSyncedLink(userId, linkId);
  if (!link) return null;
  if (link.status !== "linked") return { link, categories: [], armory: null, sections: {}, bossKills: null };

  const [categories, armory, rawBossKills] = await Promise.all([
    ownCharacterFacts(userId, linkId),
    ownCharacterArmory(userId, linkId, { includeOwnerProgress: true }),
    ownBossKills(userId, linkId).catch(() => null),
  ]);
  const facts = categories.flatMap(({ consented, fact }) => (consented && fact ? [fact] : []));
  const sections = facts.length ? factSections(facts, await loadFactNames(facts), new Date()) : {};
  const parsed = bossHistory.safeParse(rawBossKills);
  return { link, categories, armory, sections, bossKills: parsed.success ? parsed.data : null };
}

/** Owner-facing projection of the character. Fields are selected here rather than returning storage rows. */
export async function loadOwnerCharacterDetails(userId: string, linkId: string) {
  const sources = await readOwnerCharacterSources(userId, linkId);
  if (!sources || sources.link.status !== "linked") return null;
  const { link, armory, categories, sections, bossKills } = sources;
  const { name, realm, ruleset, race, class: characterClass, faction, level, lastUploadAt } = link;
  const blizzard = armory?.character && trustedNumbers(armory.character);
  const gearNote = armory?.character ? gearNumbersNote(armory.character, ["itemLevel", "gearScore"]) : null;
  const quests = blizzard?.details?.quests;
  const clock = new Date();
  const now = clock.getTime() / 1_000;
  const lockoutCapture = ownerRaidCapture(categories, clock);
  const dates = (category: "gold" | "achievements") =>
    categories.find((entry) => entry.consented && entry.category === category)?.fact?.capturedAt ?? null;
  return {
    character: { id: linkId, name, realm, ruleset, race, class: characterClass, faction, level, lastUploadAt },
    details: {
      equipmentCondition: ownerEquipmentCondition(categories),
      armory: blizzard ? {
        source: "blizzard" as const, capturedAt: blizzard.fetchedAt,
        guild: blizzard.guildName, itemLevel: blizzard.itemLevel, gearScore: blizzard.gearScore, ...(gearNote ? { gearNote } : {}),
        equipment: blizzard.equipment.map(({ slot, itemId, name, level, quality, inventoryType }) =>
          ({ slot, itemId, name, level, quality, inventoryType })),
        statistics: blizzard.details?.statistics ?? null,
        talents: blizzard.details?.talents ?? null,
        professions: blizzard.details?.professions ?? null,
        pvp: { honorableKills: blizzard.honorableKills, rank: blizzard.pvpRank },
      } : null,
      gold: sections.gold?.state === "shown"
        ? { source: "addon" as const, capturedAt: dates("gold"), stats: sections.gold.data.stats } : null,
    },
    progression: {
      armory: blizzard ? {
        source: "blizzard" as const, capturedAt: blizzard.fetchedAt,
        achievements: blizzard.details?.achievements ?? null,
        reputations: blizzard.details?.reputations ?? null,
        quests: quests ?? null,
        activeQuests: blizzard.details?.activeQuests ?? null,
        mounts: blizzard.details?.mounts ?? null,
        attunements: ruleset.toLowerCase() === "forever" ? raidAndDungeonChains.map((chain) => {
          const summary = evaluateAttunement(chain, blizzard.faction, quests, now, blizzard.level);
          const enoughEvidence = quests && !summary.maybeTruncated && summary.steps.length > 0;
          return {
            id: chain.id, name: chain.name, capturedAt: summary.asOf ?? null, complete: summary.complete || (enoughEvidence ? false : null),
            upcoming: summary.upcoming, maybeTruncated: summary.maybeTruncated,
            steps: summary.steps.map(({ step, state }) => ({ id: step.id, name: step.name, state })),
          };
        }) : null,
        playHistory: blizzard.details?.playHistory ?? null,
      } : null,
      lockouts: lockoutCapture ? { source: "addon" as const, capturedAt: lockoutCapture.capturedAt, lockouts: lockoutCapture.rows } : null,
      titles: sections.collections?.state === "shown"
        ? { source: "addon" as const, capturedAt: dates("achievements"), titles: sections.collections.data.titles } : null,
      bossKills: bossKills ? { source: "addon" as const, ...bossKills } : null,
      scores: ruleset.toLowerCase() === "forever" ? scoreOwnerProgress(sources, clock) : null,
    },
  };
}

export type OwnerCharacterDetails = NonNullable<Awaited<ReturnType<typeof loadOwnerCharacterDetails>>>;
