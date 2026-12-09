export const SIMULATION_ENGINE = {
  version: "v1.0.34",
  commit: "fff329b75e4a54a5edecd1f9718e314bf9cf89e2",
  gameBuild: "1.60.1.71309",
  // Tagged spell-store metadata stamps Mage, racials, items and shared data with this push.
  hotfixPush: 114715,
  releaseUrl: "https://github.com/wowsims/forever/releases/tag/v1.0.34",
  archiveName: "wowsimcli_windows_amd64.zip",
  archiveSha256: "acc9584cd7cbac154746e88835518cc658ea01404427a7e5df188175dc0079f9",
  executableSha256: "0071c17718fcad520cb4dd014d06a0851b7c9f17ec3f2af721ec9faf8cc4fc98",
} as const;

export const SIMULATION_SCENARIO = {
  id: "mage-fireball-v1",
  durationSeconds: 60,
  targetCount: 1,
  targetLevel: 63,
  targetType: "Humanoid",
  targetAttacks: "none",
  rotation: "Fireball (rank 11) only",
  iterations: 1000,
  seed: 15171,
  buffs: "none",
  debuffs: "none",
  consumables: "none",
  legacyPerks: "none",
  pet: "none",
  mageArmor: "none",
  distanceYards: 20,
} as const;

// Node IDs and rank caps from Everloot's build 71309 Mage catalog, in the positional
// order of the corresponding definition IDs in the pinned engine's Mage talent tree.
const MAGE_TREES = [
  [
    [105815, 2], [105813, 5], [105802, 3], [105812, 2], [105811, 2], [105810, 5],
    [105809, 2], [105808, 2], [105807, 3], [105806, 1], [105805, 2], [105804, 2],
    [105803, 3], [113627, 1], [105801, 1], [105800, 5], [105799, 3], [105798, 1],
  ],
  [
    [105796, 5], [105795, 5], [105794, 5], [105793, 2], [105792, 3], [105789, 3],
    [105791, 3], [105790, 1], [105797, 2], [105788, 3], [105787, 2], [105786, 1],
    [105785, 3], [105784, 3], [105783, 1], [105782, 3], [105781, 1],
  ],
  [
    [105780, 2], [105779, 5], [105778, 3], [105777, 5], [105774, 3], [105775, 2],
    [105776, 3], [105772, 3], [105771, 3], [105767, 1], [105770, 2], [105769, 1],
    [105768, 3], [105765, 3], [105766, 1], [105764, 2], [105763, 5], [105762, 1],
  ],
] as const;
const MAGE_RANK_LIMITS = new Map<number, number>(MAGE_TREES.flat());

// WoW inventory slots in WoWSims EquipmentSpec order and the allowed plain items
// confirmed in the pinned engine database. Slots without an entry must be empty.
const MAGE_GEAR = [
  [1, [226935]],
  [2, [22403]],
  [3, [226936]],
  [15, [272411]],
  [5, []],
  [9, [226929]],
  [10, [226930]],
  [6, [18405]],
  [7, [226933]],
  [8, [226931]],
  [11, [272406, 22339]],
  [12, [272406, 22339]],
  [13, [272438, 13968]],
  [14, [272438, 13968]],
  [16, [944, 13937]],
  [17, []],
  [18, [13938]],
] as const satisfies readonly [number, readonly number[]][];
const VERIFIED_ITEMS = new Map<number, readonly number[]>(MAGE_GEAR);
const MISSING_INPUTS = ["legacyPerks", "pet", "scenario", "engineDataRevision"];

export function record(value: unknown, keys?: readonly string[]): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const object = value as Record<string, unknown>;
  if (keys && Object.keys(object).some((key) => !keys.includes(key))) return;
  return object;
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function equipmentFrom(value: unknown) {
  if (!Array.isArray(value) || value.length !== 20) {
    throw new Error("The addon snapshot must contain all 20 equipment slots.");
  }

  const slots = new Map<number, { id: number } | null>();
  const equipped = new Set<number>();
  for (const entry of value) {
    const slot = record(entry, ["slot", "item"]);
    if (!slot || !integer(slot.slot, 0, 19) || slots.has(slot.slot)) {
      throw new Error("The addon snapshot contains an invalid or duplicate equipment slot.");
    }
    const { item } = slot;
    if (item === null) {
      slots.set(slot.slot, null);
      continue;
    }
    // The level and specialization in an item link describe tooltip display. Other
    // nonzero fields may change the item, so this benchmark requires plain links.
    const fields = typeof item === "string" && item.length <= 1024 && /^item:\d+[:\d-]*$/.test(item)
      ? item.slice(5).split(":") : [];
    const itemId = Number(fields[0]);
    const modified = fields.slice(1).some((field, index) => {
      if (field === "" || field === "0") return false;
      const linkField = index + 2;
      const tooltipMetadata = linkField === 9 || linkField === 10;
      return !tooltipMetadata || !/^\d{1,10}$/.test(field);
    });
    if (!VERIFIED_ITEMS.get(slot.slot)?.includes(itemId) || modified || equipped.has(itemId)) {
      throw new Error(`Unsupported item or modifier in equipment slot ${slot.slot}. This benchmark uses verified, unmodified Mage items.`);
    }
    slots.set(slot.slot, { id: itemId });
    equipped.add(itemId);
  }
  return { items: MAGE_GEAR.map(([slot]) => slots.get(slot) ?? {}), equippedItems: equipped.size };
}

function talentsFrom(value: unknown) {
  const talents = record(value, ["group", "treeId", "specId", "nodes"]);
  if (!talents || !integer(talents.group, 1, 2) || talents.treeId !== 1112 ||
      (talents.specId !== 1482 && talents.specId !== null) ||
      !Array.isArray(talents.nodes) || talents.nodes.length > MAGE_RANK_LIMITS.size) {
    throw new Error("This benchmark requires a complete Mage talent tree.");
  }
  const ranks = new Map<number, number>();
  let allocatedTalentRanks = 0;
  for (const entry of talents.nodes) {
    const talent = record(entry, ["nodeId", "ranks"]);
    if (!talent || !integer(talent.nodeId, 1, 2_000_000_000) || ranks.has(talent.nodeId) ||
        !integer(talent.ranks, 1, MAGE_RANK_LIMITS.get(talent.nodeId) ?? 0)) {
      throw new Error("The snapshot contains an unsupported talent node, rank or choice.");
    }
    ranks.set(talent.nodeId, talent.ranks);
    allocatedTalentRanks += talent.ranks;
  }
  if (allocatedTalentRanks > 51) throw new Error("The snapshot exceeds the Mage talent point budget.");
  const talentsString = MAGE_TREES.map((tree) => tree.map(([nodeId]) => ranks.get(nodeId) ?? 0).join("")).join("-");
  return { talentsString, allocatedTalentRanks };
}

export function buildSimulationRequest(snapshotText: string, assumptions: unknown) {
  const settings = record(assumptions, ["legacyPerks", "pet"]);
  if (settings?.legacyPerks !== "none" || settings?.pet !== "none") {
    throw new Error("Confirm the benchmark assumptions of no Legacy perks and no pet.");
  }
  if (typeof snapshotText !== "string" || snapshotText.length > 64 * 1024) {
    throw new Error("Paste an addon simulation snapshot under 64 KiB.");
  }
  let value: unknown;
  try {
    value = JSON.parse(snapshotText);
  } catch {
    throw new Error("The addon snapshot must be valid JSON.");
  }
  const snapshot = record(value, [
    "schemaVersion", "kind", "clientBuild", "observedAt", "class", "race", "level", "equipment", "talents", "missingInputs",
  ]);
  if (!snapshot || snapshot.schemaVersion !== 1 || snapshot.kind !== "characterSnapshot" ||
      !integer(snapshot.observedAt, 1, 4_102_444_800)) {
    throw new Error("Use a version 1 Everloot addon character snapshot.");
  }
  const declaredMissing: unknown = snapshot.missingInputs;
  if (!Array.isArray(declaredMissing) || declaredMissing.length !== MISSING_INPUTS.length ||
      !MISSING_INPUTS.every((input) => declaredMissing.includes(input))) {
    throw new Error("The addon snapshot must declare all missing simulation inputs.");
  }
  if (snapshot.clientBuild !== SIMULATION_ENGINE.gameBuild) {
    throw new Error(`This engine requires a snapshot from Forever ${SIMULATION_ENGINE.gameBuild}.`);
  }
  if (snapshot.class !== "MAGE" || snapshot.race !== "Human" || snapshot.level !== 60) {
    throw new Error("This benchmark supports a level 60 Human Mage.");
  }
  const { items, equippedItems } = equipmentFrom(snapshot.equipment);
  const { talentsString, allocatedTalentRanks } = talentsFrom(snapshot.talents);
  const scenario = SIMULATION_SCENARIO;
  return {
    profile: {
      class: snapshot.class, race: snapshot.race, level: snapshot.level,
      observedAt: snapshot.observedAt, equippedItems, allocatedTalentRanks,
    },
    request: {
      type: "SimTypeIndividual",
      raid: {
        numActiveParties: 1,
        parties: [{
          buffs: {},
          players: [{
            name: "Local Mage",
            class: "ClassMage",
            race: "RaceHuman",
            equipment: { items },
            talentsString,
            mage: { options: { classOptions: { defaultMageArmor: "MageArmorNone" } } },
            buffs: {},
            consumables: {},
            distanceFromTarget: scenario.distanceYards,
            rotation: { type: "TypeAPL", priorityList: [{ action: { castSpell: { spellId: { spellId: 10151 } } } }] },
          }],
        }],
        buffs: {},
        debuffs: {},
        tanks: [],
      },
      encounter: {
        duration: scenario.durationSeconds,
        durationVariation: 0,
        executeProportion20: 0,
        executeProportion35: 0,
        targets: [{ name: "Benchmark target", level: scenario.targetLevel, mobType: "MobTypeHumanoid", tankIndex: -1 }],
      },
      simOptions: { iterations: scenario.iterations, randomSeed: String(scenario.seed) },
    },
  };
}
