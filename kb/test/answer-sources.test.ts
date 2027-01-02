import { expect, test } from "vitest";
import { answerSources, answerSourcesFactsFromRecords, evidenceAnswers, formatAnswerSources, furtherReading, type AnswerSourcesFacts } from "../src/answer-sources.js";
import { openDb } from "../src/db.js";
import { SOME_WORDS } from "../src/search.js";
import { replaceSourceRows, type EntityInput } from "../src/entities.js";
import { parseRecords } from "@everloot/protocol";
import { fileURLToPath } from "node:url";
import { buildFilesIndex, readFilesIndex } from "../src/files-evidence.js";

const row = (extId: string, name: string, body: string, extra: Partial<EntityInput> = {}): EntityInput => ({
  kind: "lore_page", extId, name, body, gameVersion: "lore", sourceUrl: `https://example.test/${extId}`, retrievedAt: "2023-11-13", ...extra,
});

async function seed() {
  const db = openDb(":memory:");
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
    row("thrall", "Thrall", "Thrall is the former Warchief of the Horde. He wielded the Doomhammer."),
    row("peacebloom", "Peacebloom", "Peacebloom is a herb found in starting zones."),
  ]);
  await replaceSourceRows(db, "curated", ["lore_page"], [
    row("forever-thrall", "Thrall in Forever", "In WoW: Forever, Thrall stands in Orgrimmar.", { gameVersion: "forever" }),
  ]);
  return db;
}

const base = { capturedAt: "2026-10-09T00:00:00Z" };

test.each([
  "Do I have to equip the Drakefire Amulet for Onyxia?",
  "Does the Drakefire Amulet need to be equipped?",
])("%s gets the inventory rule without a readiness check", async (question) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null);
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toMatchObject({
    kind: "curated",
    claim: expect.stringMatching(/Drakefire Amulet.*bags.*unequipped/),
    source: { url: expect.stringContaining("news.blizzard.com") },
  });
  expect(formatAnswerSources(result, false)).not.toContain("current character check");
});

test("Artisan Writs use the dated Forever hotfix ahead of archive matches", async () => {
  const db = await seed();
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
    row("old-writ", "Craftsman's Writ", "Craftsman's Writs are repeatable quests."),
  ]);
  const question = "Are Artisan Craftsman's Writs still daily and how much reputation do they give now?";
  const result = await answerSources(db, { question, limit: 3 }, null, null);
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toMatchObject({
    kind: "curated", asOf: "2026-12-08",
    claim: expect.stringMatching(/one-time.*300 reputation/),
    source: { url: expect.stringContaining("news.blizzard.com/en-us/article/24315281/") },
  });
});

test.each(["blasted lands horde flight path retail", "Where is Onyxia in Retail WoW?"])(
  "%s gets a version scope reply with no Forever evidence", async (question) => {
    const result = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
    expect(result.evidence).toEqual([]);
    expect(formatAnswerSources(result, false)).toBe("Everloot covers WoW: Forever. This question asks about Retail WoW.");
  },
);

test.each(["WoW: Forever vs Retail WoW flight paths", "What is Peacebloom's price at retail?"])(
  "%s does not establish a Retail-only question", async (question) => {
    const result = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
    expect(result.unavailable?.predicate).not.toBe("game version");
  },
);

test.each(["Were Artisan Writs daily before the hotfix?", "Where can I farm Artisan Writs for reputation?"])(
  "%s is outside the current repeatability and reward answer", async (question) => {
    const result = await answerSources(await seed(), { question, limit: 3 }, null, null);
    expect(result.evidence.some(({ source }) => source.url.includes("24315281"))).toBe(false);
  },
);

const foreverFiles = () => readFilesIndex(fileURLToPath(new URL("../../web/src/data/game-data", import.meta.url)));

test("a French flight lookup uses the same current files and source as English", async () => {
  const db = await seed();
  const files = foreverFiles();
  const english = await answerSources(db, { question: "How do I fly to Lakeshire?", limit: 3 }, null, null, files);
  const question = "Comment prendre un vol pour Lakeshire ?";
  const french = await answerSources(db, { question, limit: 3 }, null, null, files);
  expect(french.evidence).toHaveLength(1);
  expect(french.evidence[0]).toEqual({ ...english.evidence[0],
    claim: expect.stringMatching(/Lakeshire : point de vol à Redridge Mountains pour l\u2019Alliance.*débloqué.*Version de WoW: Forever/),
  });
  expect(french.unavailable).toBeUndefined();
  expect(evidenceAnswers(question, french.evidence[0]!)).toBe(true);
});

test("a French current-level question keeps a wiki level historical", async () => {
  const db = openDb(":memory:");
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
    row("tallowfang", "Tallowfang", "Tallowfang was a level 28 elite worg."),
  ]);
  const current = await answerSources(db, { question: "Quel est le niveau actuel de Tallowfang ?", limit: 3 }, null, null);
  expect(current.unavailable?.predicate).toBe("level");
  expect(current.evidence).toEqual([expect.objectContaining({ kind: "lore", claim: expect.stringContaining("level 28") })]);
  const historical = await answerSources(db, { question: "Que dit la Warcraft Wiki de 2023 sur Tallowfang ?", limit: 3 }, null, null);
  expect(historical.unavailable).toBeUndefined();
  expect(historical.evidence).toEqual(current.evidence);
});

test.each([
  ["How do I fly to Lakeshire?", /Lakeshire.*flight master in Redridge Mountains.*Alliance/],
  ["¿Cómo vuelo a Lakeshire?", /Lakeshire.*punto de vuelo en Redridge Mountains.*la Alianza.*desbloqueaste.*Versión de WoW: Forever/],
  ["Como volar a Lakeshire", /Lakeshire.*punto de vuelo en Redridge Mountains.*la Alianza/],
])("%s finds the named destination in the language of the question", async (question, claim) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  expect(result.evidence).toHaveLength(1);
  const [answer] = result.evidence;
  expect(answer).toMatchObject({
    claim: expect.stringMatching(claim),
    url: expect.stringMatching(/\/map\?zone=1433&x=/),
    source: { title: expect.stringMatching(/found in game files, unconfirmed/i) },
  });
  expect(evidenceAnswers(question, answer!)).toBe(true);
});

test.each([
  ["How do I fly to Booty Bay?", "Alliance and Horde"],
  ["¿Cómo vuelo a Booty Bay?", "la Alianza y la Horda"],
])("%s combines the faction entries at Booty Bay", async (question, factions) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toMatchObject({ claim: expect.stringContaining(factions), url: "https://everloot.app/map?zone=1434" });
});

test.each([
  "How do I fly to Summit of Eternity?",
  "How do I fly to Lakeshire from Stormwind?",
  "¿Cómo vuelo a Lakeshire desde Stormwind?",
])("%s has no direct destination claim", async (question) => {
  const { evidence } = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  expect(evidence.some((e) => evidenceAnswers(question, e))).toBe(false);
  expect(evidence.map((e) => e.claim).join(" ")).not.toContain("Summit of Eternity");
});

test.each([
  ["How do I level Alchemy?", /Alchemy.*recipe spell 2329.*yellow at 55 and grey at 95/, "/alchemy", "files"],
  ["¿Cómo subo Mining?", /Mining.*mine deposits at your current skill/, "/mining/gathering", "curated"],
  ["What can Alchemy make?", /Alchemy.*recipes produce items.*2454/, "/alchemy", "files"],
  ["¿Qué puedo hacer con Fishing?", /Fishing.*recipes produce items.*279967/, "/fishing", "files"],
])("%s answers with the named profession's published facts", async (question, claim, page, kind) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  expect(result.unavailable).toBeUndefined();
  const [answer] = result.evidence;
  expect(answer).toMatchObject({ kind, claim: expect.stringMatching(claim), url: `https://everloot.app/tools/professions${page}` });
  expect(evidenceAnswers(question, answer!)).toBe(true);
});

test("profession facts do not answer a different recipe or gold question", async () => {
  const result = await answerSources(await seed(), { question: "What can Alchemy make the most gold with?", limit: 3 }, null, null, foreverFiles());
  expect(result.evidence.some((e) => /recipes produce items/.test(e.claim))).toBe(false);
});

test.each(["What riding skill does Translocation need?", "¿Cuánto riding necesito para Translocation?"])("%s keeps the mount type's explicit zero", async (question) => {
  const { evidence } = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  const answer = evidence.find((e) => e.claim.startsWith("Translocation:"));
  expect(answer?.claim).toContain("riding skill 0 for this mount type");
  expect(evidenceAnswers(question, answer!)).toBe(true);
});

test.each(["What level is Onyxia's Lair?", "¿De qué nivel es Onyxia's Lair?"])("%s answers with the raid's recorded tuning level", async (question) => {
  const { evidence } = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  const answer = evidence.find((e) => e.claim.startsWith("Onyxia's Lair:"));
  expect(answer).toMatchObject({ kind: "files", claim: expect.stringContaining("a raid, level 60"), url: expect.stringContaining("/instances/249-") });
  expect(evidenceAnswers(question, answer!)).toBe(true);
});

test.each(["Ruins of Ahn'Qiraj", "Ahn'Qiraj Temple"])("a level question identifies %s without guessing its level", async (name) => {
  const question = `What level is ${name}?`;
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  expect(result.evidence.some((e) => e.claim.startsWith(`${name}: a raid`))).toBe(true);
  expect(result.evidence.some((e) => evidenceAnswers(question, e))).toBe(false);
  expect(result.unavailable?.predicate).toBe("level");
});

test.each([
  "blasted lands horde flight path",
  "Does the Blasted Lands have a Horde flight path?",
  "Where is the closest Horde flight master to the Blasted Lands in WoW: Forever?",
])("%s answers from the current map and explains the faction restriction", async (question) => {
  const db = await seed();
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
    row("blasted-lands", "Blasted Lands", "Dreadmaul Hold has a Horde flight path in the Blasted Lands."),
    row("badlands", "Badlands", "Kargath is a Horde flight path in the Badlands."),
  ]);
  const result = await answerSources(db, { question, limit: 3 }, null, null, foreverFiles());
  expect(result.unavailable).toBeUndefined();
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toMatchObject({
    kind: "files",
    url: "https://everloot.app/map?zone=1435&x=46.1&y=54.7",
    source: { title: expect.stringMatching(/WoW: Forever game files, build 1\.60\./) },
  });
  const shown = formatAnswerSources(result, false);
  expect(shown).toContain("no Horde flight path in Blasted Lands");
  expect(shown).toContain("Nethergarde Keep (Alliance only)");
  expect(shown).toContain("Stonard in Swamp of Sorrows");
  expect(shown).toContain("https://everloot.app/map?zone=1435&x=46.1&y=54.7");
  expect(shown).not.toMatch(/Dreadmaul Hold|Kargath/);
});

test("an Alliance flight question points to the usable local flight master", async () => {
  const result = await answerSources(await seed(), { question: "alliance flight path in blasted lands", limit: 1 }, null, null, foreverFiles());
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]?.claim).toContain("Alliance: use Nethergarde Keep in Blasted Lands");
  expect(result.evidence[0]?.url).toMatch(/^https:\/\/everloot\.app\/map\?zone=1419&x=/);
});

test.each([
  "blasted lands horde flight path retail",
  "where is horde flight path from badlands to blasted lands",
  "blasted lands horde flight path vs alliance",
  "blasted lands horde flight path and quest rewards",
])("%s keeps the original search for a question outside the faction lookup", async (question) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null, foreverFiles());
  expect(result.evidence.some(({ claim }) => claim.includes("Nethergarde Keep (Alliance only)"))).toBe(false);
});

test("a nearby suggestion can use a neutral point but excludes unreleased zones and other continents", async () => {
  const coast = { uiMapId: 1420, name: "Test Coast", continentId: 0, bounds: { top: 8, bottom: -8, left: 8, right: -8 } };
  const fields = { uiMapId: 1421, name: "Test Fields", continentId: 0, bounds: { top: 30, bottom: 12, left: 8, right: -8 } };
  const island = { ...coast, uiMapId: 1422, name: "Test Island", continentId: 1 };
  const hidden = { ...coast, uiMapId: 1500, name: "Hidden Coast" };
  const files = buildFilesIndex({ map: {
    schema: "everloot.world-map/1", source: { product: "wowf", version: "1.60.1.1" },
    zones: [coast, fields, island], heldBackZones: [hidden],
    flightNodes: [
      { id: 1, name: "Shared Roost", uiMapId: fields.uiMapId, continentId: 0, faction: "both", worldX: 15, worldY: 0 },
      { id: 2, name: "Unreleased Roost", uiMapId: hidden.uiMapId, continentId: 0, faction: "horde", worldX: 0, worldY: 0 },
      { id: 3, name: "Other Continent Roost", uiMapId: island.uiMapId, continentId: 1, faction: "horde", worldX: 0, worldY: 0 },
    ],
  } });
  const result = await answerSources(await seed(), { question: "test coast horde flight path", limit: 3 }, null, null, files);
  expect(result.evidence[0]?.claim).toContain("Shared Roost in Test Fields");
  expect(result.evidence[0]?.url).toMatch(/zone=1421/);
  expect(formatAnswerSources(result, false)).not.toMatch(/Unreleased Roost|Other Continent Roost/);
});

test.each([
  ["Where do I train Master Cooking in WoW Forever as Horde? I'm at 225 Cooking.", "#training-horde"],
  ["How can I learn Artisan Cooking as Alliance?", "#training-alliance"],
  ["Wehere to train Master Cooking.", "#training"],
])("Cooking training %s gives the published cap unlock without lore fallback", async (question, anchor) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null);
  expect(result.unavailable).toBeUndefined();
  expect(result.evidence).toHaveLength(1);
  const [answer] = result.evidence;
  expect(answer).toMatchObject({
    kind: "curated",
    url: `https://everloot.app/tools/professions/cooking${anchor}`,
    source: { title: "Efficient Games quest requirements", url: expect.stringContaining("eg-link-output-wowf") },
    asOf: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  });
  expect(answer?.claim).toContain("character level 35 and 225 Cooking");
  expect(answer?.claim).toContain("Clamlette Surprise (quest 6610) to raise your cap to 300");
  expect(answer?.claim).toContain("12 × Giant Egg, 10 × Zesty Clam Meat, 20 × Alterac Swiss");
  expect(answer?.claim).toContain("Dirge Quikcleave");
});

test.each([
  "I'm level 32 and stuck at 225 Cooking",
  "Level 32, Cooking 225, why am I stuck?",
  "Lvl 32 and stuck at Cooking 225 in WoW: Forever as Horde",
])("%s explains which Artisan requirement the player is missing", async (question) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null);
  const [answer] = result.evidence;
  expect(result.evidence).toHaveLength(1);
  expect(answer).toMatchObject({
    kind: "curated",
    claim: expect.stringMatching(/^At character level 32, reach level 35 first\. You already meet the 225 Cooking requirement\./),
    url: expect.stringContaining("/tools/professions/cooking#training"),
  });
  expect(answer?.claim).toContain("Clamlette Surprise");
  expect(answer?.claim).toContain("build 1.60.");
});

test.each([
  ["I'm stuck at 225 Cooking", "You meet the 225 Cooking requirement. Check that your character is at least level 35."],
  ["Can I train Artisan Cooking at level 35 with 224 Cooking?", "Raise your Cooking skill from 224 to 225 first."],
  ["Can I train Artisan Cooking at level 35 with 225 Cooking?", "Your reported level and Cooking skill meet the requirements."],
  ["I'm level 32 with 224 Cooking. Can I train Artisan Cooking?", "At character level 32, reach level 35 first. Raise your Cooking skill from 224 to 225."],
  ["Can I get past 225 Cooking at level 32?", "At character level 32, reach level 35 first."],
])("%s gives the next step supported by the stated details", async (question, guidance) => {
  const result = await answerSources(await seed(), { question, limit: 3 }, null, null);
  expect(result.evidence[0]?.claim.startsWith(guidance)).toBe(true);
  expect(result.evidence[0]?.claim).toContain("Clamlette Surprise");
  if (question.includes("get past")) expect(result.evidence[0]?.claim).not.toContain("already meet");
});

test.each([
  "Where do I train Master Cooking in Outland?",
  "Master Cooking Cookbook",
  "I'm level 32 and stuck at 225 Cooking in Retail",
  "I'm level 32 and stuck at 225 Cooking. Where do Giant Eggs drop?",
  "I'm level 32 or 38 and stuck at 225 Cooking",
  "I'm level 32 and stuck at 150 Cooking",
  "I'm level 32 and stuck at 225 Fishing and 200 Cooking",
  "Cooking level 32 and stuck at 225 Cooking",
  "I'm level 80 and stuck at 225 Cooking",
  "I'm level -32 and stuck at 225 Cooking",
])(
  "Cooking training leaves the query %s to the regular evidence search", async (question) => {
    const result = await answerSources(await seed(), { question, limit: 3 }, null, null);
    expect(result.evidence.some((evidence) => evidence.claim.includes("Clamlette Surprise"))).toBe(false);
  },
);

test.each([
  ["what level is Synthetic Quest", "level", "quest_page"],
  ["who sells Synthetic Cloth", "vendor", "entity_relations with sold_by"],
  ["which class has Synthetic Talent", "class", "talent_tree"],
  ["what drops Synthetic Cloth", "drop source", "entity_relations with dropped_by, then item_page"],
  ["how do I level First Aid", "profession leveling", "profession_path"],
])("unavailable tools match their supported facts: %s", async (question, predicate, tool) => {
  const result = await answerSources(openDb(":memory:"), { question, limit: 8 }, null, null);
  expect(result.unavailable?.predicate).toBe(predicate);
  expect(result.unavailable?.message).toContain(tool);
  if (predicate === "level") expect(result.unavailable?.message).not.toContain("npc_page");
});

test("one predicate governs claims even when a source title contains question words", () => {
  const piece = { kind: "files" as const, claim: "Synthetic Horse: riding skill 75.", source: { title: "riding", url: "https://example.test" }, licence: "test", asOf: null };
  expect(evidenceAnswers("what level riding", piece, "level")).toBe(false);
  expect(evidenceAnswers("what level riding", piece, "riding skill")).toBe(true);
  expect(evidenceAnswers("what level riding", piece, null)).toBe(false);
});

test.each(["what is Legion instances by level", "qué es Legion instances by level"])("direct lore titles do not request their embedded predicates: %s", async (question) => {
  const db = openDb(":memory:");
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [row("legion", "Legion instances by level", "A list of instances.")]);
  const result = await answerSources(db, { question, limit: 8 }, null, null);
  expect(result.evidence[0]!.source.title).toBe("Legion instances by level");
  expect(result.unavailable).toBeUndefined();
  expect(evidenceAnswers(question, result.evidence[0]!)).toBe(true);
});
function facts(): AnswerSourcesFacts {
  const records: unknown[] = [];
  for (const [i, install] of ["install-a", "install-b", "install-c"].entries()) {
    records.push({ ...base, installId: install, eventId: `name-${i}`, kind: "item_seen", itemId: 1234, name: "Peacebloom", quality: "common" });
    records.push({ ...base, installId: install, eventId: `seen-${i}`, kind: "npc_sighting", npcId: 456, name: "Forest Spider", mapId: 141, x: 40 + i, y: 61, level: 5, reaction: "hostile", positionKind: "npc" });
    for (let k = 0; k < 4; k++) {
      records.push({ ...base, installId: install, eventId: `loot-${i}-${k}`, kind: "loot", sourceNpcId: 456, sourceEvidence: "loot-api", items: k === 0 ? [{ itemId: 1234, count: 1 }] : [] });
    }
  }
  const parsed = parseRecords(records);
  expect(parsed.receipt.rejected).toEqual([]);
  return answerSourcesFactsFromRecords(parsed.records);
}

test("observed facts come first with install counts, then lore; every piece has a source URL and a licence", async () => {
  const result = await answerSources(await seed(), { question: "Where does Peacebloom drop, and who is Thrall?", limit: 8 }, facts(), "2026-10-18T10:00:00Z");
  const kinds = result.evidence.map((e) => e.kind);
  expect(kinds.indexOf("observed")).toBe(0);
  expect(kinds).toContain("curated");
  expect(kinds).toContain("lore");
  expect(kinds.lastIndexOf("curated")).toBeLessThan(kinds.indexOf("lore"));
  const drop = result.evidence.find((e) => e.kind === "observed" && e.claim.includes("dropped from"))!;
  expect(drop.claim).toContain("Peacebloom dropped from NPC 456 Forest Spider in 3 of 12 loot windows");
  expect(drop).toMatchObject({ support: 3, licence: "CC BY-SA 4.0", asOf: "2026-10-18T10:00:00Z", source: { url: "https://everloot.app/database/items/1234" } });
  const thrall = result.evidence.find((e) => e.source.title === "Thrall")!;
  expect(thrall).toMatchObject({ kind: "lore", claim: "Thrall: Thrall is the former Warchief of the Horde.", licence: "CC-BY-SA-4.0", asOf: "2023-11-13" });
  for (const e of result.evidence) {
    expect(e.source.url).toMatch(/^https:\/\//);
    expect(e.licence.length).toBeGreaterThan(0);
  }
  expect(result.furtherReading.map((l) => l.site)).toEqual(["Warcraft Wiki"]);
  const text = formatAnswerSources(result, true);
  expect(text).toContain("[observed in play, 3 installs]");
  expect(text).toContain("Further reading (links only, nothing fetched)");
  expect(text).not.toMatch(/wowhead\.com|icy-veins\.com/i);
});

test.each(["What drops Synthetic Night Cloth?", "¿Qué suelta Synthetic Night Cloth?"])("%s distinguishes the three published drop tiers", async (question) => {
  const db = openDb(":memory:");
  const reporters = ["fixture-reporter-a", "fixture-reporter-b", "fixture-reporter-c"];
  const item = { itemId: 800001, name: "Synthetic Night Cloth" };
  const names = reporters.map((installId) => ({ kind: "item_seen", installId, ...item }));
  try {
    for (const [index, label] of ["reported by 1 player", "verified by 2 players", "confirmed by 3 players"].entries()) {
      const count = index + 1;
      const loot = reporters.slice(0, count).map((installId) => ({
        kind: "loot", installId, sourceEvidence: "loot-api", sourceNpcId: 800002, items: [{ itemId: item.itemId, count: 1 }],
      }));
      const result = await answerSources(db, { question, limit: 3 }, answerSourcesFactsFromRecords([...names, ...loot]), "2026-12-18T00:00:00Z");
      const evidence = result.evidence.find((piece) => piece.kind === "observed");
      expect(evidence?.support).toBe(count);
      expect(evidence?.claim).toContain(`${count} of ${count} loot windows`);
      expect(evidence?.claim).toContain(label);
      expect(JSON.stringify(result)).not.toContain("fixture-reporter-");
    }
  } finally { db.close(); }
});

test.each([
  ["What is the drop rate for Synthetic Keeper's Cloth from Synthetic Moss Keeper's Guard?", true],
  ["What's the drop chance from Synthetic Moss Keeper's Guard for Synthetic Keeper's Cloth?", true],
  ["À quelle fréquence Synthetic Moss Keeper's Guard lâche Synthetic Keeper's Cloth ?", true],
  ["À quelle fréquence Synthetic Ash Keeper's Guard lâche Synthetic Keeper's Cloth ?", false],
  ["¿Cuál es la tasa de caída de Synthetic Keeper's Cloth que suelta Synthetic Moss Keeper's Guard?", true],
  ["What is the drop rate for Synthetic Keeper’s  Cloth from Synthetic Moss Keeper’s Guard?", true],
  ["¿Cuál es la tasa de caída de Synthetic Keeper’s Cloth que suelta Synthetic Moss  Keeper’s Guard?", true],
  ["¿Qué tan seguido el Synthetic Moss Keeper’s Guard suelta Synthetic Keeper’s Cloth?", true],
  ["Que tan seguido la Synthetic Moss Keeper’s Guard  suelta Synthetic Keeper’s Cloth", true],
  ["What is the drop rate for Item 800001 from NPC 800002?", true],
  ["What is the drop rate of Synthetic Keeper's Cloth from Moss Keeper's Guard?", false],
  ["¿Cuál es la tasa de caída para Synthetic Keeper's Cloth que suelta Synthetic Reed Keeper?", false],
  ["¿Qué tan seguido el Synthetic Reed Keeper suelta Synthetic Keeper’s Cloth?", false],
  ["Did Synthetic Moss Keeper's Guard drop Synthetic Keeper's Cloth?", true],
  ["Did Synthetic Reed Keeper drop Synthetic Keeper's Cloth?", false],
  ["Did Synthetic Moss Keeper's Guard ever drop Synthetic Keeper's Cloth?", true],
  ["Did Synthetic Reed Keeper ever drop Synthetic Keeper's Cloth?", false],
  ["¿Soltó Synthetic Moss Keeper's Guard un Synthetic Keeper's Cloth?", true],
  ["¿Soltó Synthetic Reed Keeper un Synthetic Keeper's Cloth?", false],
  ["¿Soltó Synthetic Reed Keeper alguna vez un Synthetic Keeper's Cloth?", false],
  ["Did Synthetic Moss Keeper's Guard drop Synthetic Keeper's Cloth in the current build?", false],
  ["¿Soltó Synthetic Moss Keeper's Guard un Synthetic Keeper's Cloth en la versión actual?", false],
])("%s only uses the requested loot source", async (question, matched) => {
  const db = openDb(":memory:");
  const item = { itemId: 800001, name: "Synthetic Keeper's Cloth" };
  const npc = { npcId: 800002, name: "Synthetic Moss Keeper's Guard" };
  const names = ["fixture-a", "fixture-b", "fixture-c"].flatMap((installId) => [
    { kind: "item_seen", installId, ...item },
    { kind: "npc_sighting", installId, ...npc, mapId: 141, x: 40, y: 61, positionKind: "npc" },
  ]);
  const hit = { kind: "loot", installId: "fixture-a", sourceEvidence: "loot-api", sourceNpcId: npc.npcId, items: [{ itemId: item.itemId, count: 1 }] };
  const miss = { ...hit, installId: "fixture-b", items: [] };
  try {
    const result = await answerSources(db, { question, limit: 3 }, answerSourcesFactsFromRecords([...names, hit, miss]), null);
    if (matched) {
      expect(result.unavailable).toBeUndefined();
      expect(result.evidence).toMatchObject([{ kind: "observed", support: 2, claim: expect.stringContaining("1 of 2 loot windows players opened (50%, verified by 2 players)") }]);
    } else {
      expect(result.unavailable?.predicate).toBe("drop source");
      expect(result.evidence).toEqual([]);
    }
    expect(JSON.stringify(result)).not.toContain("fixture-");
  } finally { db.close(); }
});

test("a known NPC name gives its agreed position; a name that only part of a word matches is left alone", async () => {
  const result = await answerSources(await seed(), { question: "Where is the Forest Spider? Not the Spiderling.", limit: 5 }, facts(), null);
  const pin = result.evidence.find((e) => e.claim.startsWith("Forest Spider was seen"))!;
  expect(pin).toMatchObject({ kind: "observed", support: 3, source: { url: "https://everloot.app/database/npcs/456" } });
  expect(pin.claim).toContain("map 141 at 41, 61");
  expect(result.evidence.some((e) => e.claim.includes("Peacebloom"))).toBe(false);
});

test("asked what an NPC drops, the answer lists drops from loot windows three installs opened, with the install count", async () => {
  const records: unknown[] = [];
  for (const [i, install] of ["install-a", "install-b", "install-c"].entries()) {
    records.push({ ...base, installId: install, eventId: `name-${i}`, kind: "item_seen", itemId: 1234, name: "Peacebloom", quality: "common" });
    records.push({ ...base, installId: install, eventId: `seen-${i}`, kind: "npc_sighting", npcId: 456, name: "Forest Spider", mapId: 141, x: 40 + i, y: 61, level: 5, reaction: "hostile", positionKind: "npc" });
    records.push({ ...base, installId: install, eventId: `lurker-${i}`, kind: "npc_sighting", npcId: 789, name: "Webwood Lurker", mapId: 141, x: 50, y: 50 + i, level: 7, reaction: "hostile", positionKind: "npc" });
    for (let k = 0; k < 4; k++) {
      records.push({ ...base, installId: install, eventId: `loot-${i}-${k}`, kind: "loot", sourceNpcId: 456, sourceEvidence: "loot-api", items: k === 0 ? [{ itemId: 1234, count: 1 }] : [] });
    }
    // Only two installs opened a Webwood Lurker's loot window, so its rate has not reached agreement.
    if (i < 2) records.push({ ...base, installId: install, eventId: `lurker-loot-${i}`, kind: "loot", sourceNpcId: 789, sourceEvidence: "loot-api", items: [{ itemId: 1234, count: 1 }] });
  }
  const parsed = parseRecords(records);
  expect(parsed.receipt.rejected).toEqual([]);
  const twoNpcs = answerSourcesFactsFromRecords(parsed.records);
  for (const question of ["what does Forest Spider drop", "What loot does the Forest Spider have?"]) {
    const result = await answerSources(await seed(), { question, limit: 8 }, twoNpcs, "2026-10-18T10:00:00Z");
    const drops = result.evidence.filter((e) => e.kind === "observed" && e.claim.includes("dropped from"));
    expect(drops.map((e) => e.claim)).toEqual(["Peacebloom dropped from Forest Spider in 3 of 12 loot windows players opened (25%), reported by 3 installs."]);
    expect(drops[0]).toMatchObject({ support: 3, source: { url: "https://everloot.app/database/npcs/456" } });
    expect(evidenceAnswers(question, drops[0]!)).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/install-[abc]/);
  }
  const lurker = await answerSources(await seed(), { question: "what does Webwood Lurker drop", limit: 8 }, twoNpcs, null);
  expect(lurker.evidence.some((e) => e.claim.includes("dropped from Webwood Lurker"))).toBe(false);
  // Not asked about drops: no drop claims.
  const where = await answerSources(await seed(), { question: "Where is the Forest Spider?", limit: 8 }, twoNpcs, null);
  expect(where.evidence.some((e) => e.claim.includes("dropped from"))).toBe(false);
});

test("an accepted drop credits the installs that saw the item, not every window opener, in English and Spanish", async () => {
  const records: unknown[] = [];
  for (const [i, install] of ["install-a", "install-b", "install-c", "install-d"].entries()) {
    records.push({ ...base, installId: install, eventId: `name-${i}`, kind: "item_seen", itemId: 1234, name: "Peacebloom", quality: "common" });
    records.push({ ...base, installId: install, eventId: `seen-${i}`, kind: "npc_sighting", npcId: 456, name: "Forest Spider", mapId: 141, x: 40 + i, y: 61, level: 5, reaction: "hostile", positionKind: "npc" });
    // Four installs open a window; three of them see Peacebloom in it.
    records.push({ ...base, installId: install, eventId: `loot-${i}`, kind: "loot", sourceNpcId: 456, sourceEvidence: "loot-api", items: i < 3 ? [{ itemId: 1234, count: 1 }] : [] });
  }
  const parsed = parseRecords(records);
  expect(parsed.receipt.rejected).toEqual([]);
  const threeSaw = answerSourcesFactsFromRecords(parsed.records);
  expect(threeSaw.items.rates).toEqual([expect.objectContaining({ sourceNpcId: 456, itemId: 1234, reporters: 4, itemReporters: 3 })]);
  for (const question of ["what does Forest Spider drop", "¿Qué suelta Forest Spider?", "Does Forest Spider drop Peacebloom?", "¿Forest Spider suelta Peacebloom?"]) {
    const result = await answerSources(await seed(), { question, limit: 8 }, threeSaw, null);
    const drops = result.evidence.filter((e) => e.claim.includes("dropped from"));
    expect(drops.length).toBeGreaterThan(0);
    expect(drops.every((e) => e.support === 3)).toBe(true);
    // The label never credits the fourth install, which opened a window without the item.
    expect(drops.every((e) => /(?:confirmed by 3 players|reported by 3 installs)/.test(e.claim))).toBe(true);
    const dropLines = formatAnswerSources(result, true).split("\n").filter((line) => line.includes("dropped from"));
    expect(dropLines.length).toBeGreaterThan(0);
    expect(dropLines.every((line) => line.includes("[observed in play, 3 installs]"))).toBe(true);
    expect(drops.some((e) => evidenceAnswers(question, e))).toBe(true);
  }
});

test("a drop from an NPC needs three installs that saw the item, not three that opened the window, in English and Spanish", async () => {
  const records: unknown[] = [];
  for (const [i, install] of ["install-a", "install-b", "install-c"].entries()) {
    records.push({ ...base, installId: install, eventId: `name-${i}`, kind: "item_seen", itemId: 1234, name: "Peacebloom", quality: "common" });
    records.push({ ...base, installId: install, eventId: `seen-${i}`, kind: "npc_sighting", npcId: 456, name: "Forest Spider", mapId: 141, x: 40 + i, y: 61, level: 5, reaction: "hostile", positionKind: "npc" });
    // Each install opens one window; only the first sees Peacebloom in it.
    records.push({ ...base, installId: install, eventId: `loot-${i}`, kind: "loot", sourceNpcId: 456, sourceEvidence: "loot-api", items: i === 0 ? [{ itemId: 1234, count: 1 }] : [] });
  }
  const parsed = parseRecords(records);
  expect(parsed.receipt.rejected).toEqual([]);
  const oneSaw = answerSourcesFactsFromRecords(parsed.records);
  expect(oneSaw.items.rates).toEqual([expect.objectContaining({ sourceNpcId: 456, itemId: 1234, reporters: 3, itemReporters: 1 })]);
  for (const question of ["what does Forest Spider drop", "¿Qué suelta Forest Spider?"]) {
    const result = await answerSources(await seed(), { question, limit: 8 }, oneSaw, null);
    expect(result.evidence.some((e) => e.claim.includes("dropped from"))).toBe(false);
    expect(result.evidence.map((e) => e.claim)).toContain("Forest Spider is a known NPC; no drop from it has been seen by three installs yet, which is unrecorded, not zero.");
    expect(result.evidence.some((e) => evidenceAnswers(question, e))).toBe(false);
  }
  // Naming the item as well does not let the one-install drop answer for the NPC.
  for (const question of ["Does Forest Spider drop Peacebloom?", "¿Forest Spider suelta Peacebloom?"]) {
    const mixed = await answerSources(await seed(), { question, limit: 8 }, oneSaw, null);
    expect(mixed.evidence.some((e) => e.claim.includes("dropped from"))).toBe(false);
    expect(mixed.evidence.some((e) => evidenceAnswers(question, e))).toBe(false);
  }
  // Asked from the item's side only, the existing tiered drop is unchanged.
  const itemOnly = await answerSources(await seed(), { question: "What drops Peacebloom?", limit: 8 }, oneSaw, null);
  expect(itemOnly.evidence.map((e) => e.claim)).toContain("Peacebloom dropped from NPC 456 Forest Spider in 1 of 3 loot windows players opened (33.3%, confirmed by 3 players).");
  // Stored facts built before the per-item count never reach agreement.
  const stored = { ...oneSaw, items: { ...oneSaw.items, rates: oneSaw.items.rates.map(({ itemReporters: _drop, ...row }) => ({ ...row })) } };
  const old = await answerSources(await seed(), { question: "what does Forest Spider drop", limit: 8 }, stored, null);
  expect(old.evidence.some((e) => e.claim.includes("dropped from"))).toBe(false);
  expect(JSON.stringify([oneSaw.items.names.length, old])).not.toMatch(/install-[abc]/);
});

test("a position names its zone when the game files have it, and keeps the map id when they do not", async () => {
  const files = { build: "1.60.1.70707", extractedAt: null, facts: [], zones: { 141: "Teldrassil" } };
  const named = await answerSources(await seed(), { question: "Where is the Forest Spider?", limit: 3 }, facts(), null, files);
  expect(named.evidence.find((e) => e.claim.startsWith("Forest Spider was seen"))!.claim).toBe("Forest Spider was seen in Teldrassil at 41, 61.");
  const unnamed = await answerSources(await seed(), { question: "Where is the Forest Spider?", limit: 3 }, facts(), null, { ...files, zones: {} });
  expect(unnamed.evidence.find((e) => e.claim.startsWith("Forest Spider was seen"))!.claim).toBe("Forest Spider was seen on map 141 at 41, 61.");
});

test("an unrecorded name keeps its room after factual evidence within the limit", async () => {
  // Three installs agree on the item's name, and none has looted it: a known item with no drop source yet.
  const records: unknown[] = ["install-a", "install-b", "install-c"].map((installId, i) => (
    { ...base, installId, eventId: `hammer-${i}`, kind: "item_seen", itemId: 17182, name: "Doomhammer", quality: "legendary" }
  ));
  const parsed = parseRecords(records);
  expect(parsed.receipt.rejected).toEqual([]);
  const result = await answerSources(await seed(), { question: "Did Thrall carry the Doomhammer?", limit: 2 }, answerSourcesFactsFromRecords(parsed.records), null);
  expect(result.evidence.map((e) => e.kind)).toEqual(["curated", "observed"]);
  expect(result.evidence[1]!.claim).toContain("unrecorded, not zero");
  expect(result.evidence[1]!.support).toBeUndefined();
  expect(formatAnswerSources(result, true)).toContain("[observed in play] Doomhammer is a known item");
  expect(result.evidence).toHaveLength(2);
});

test("nothing found is said plainly, never invented; without the corpus, lore still answers and the text says observations are unrecorded", async () => {
  const empty = await answerSources(await seed(), { question: "xyzzy plugh", limit: 8 }, facts(), null);
  expect(empty.evidence).toEqual([]);
  expect(formatAnswerSources(empty, true)).toContain("No evidence found");
  const loreOnly = await answerSources(await seed(), { question: "Who is Thrall?", limit: 8 }, null, null);
  expect(loreOnly.evidence.map((e) => e.kind)).toEqual(["curated", "lore"]);
  expect(formatAnswerSources(loreOnly, false)).toContain("not connected here, so the observed layer is unrecorded, not empty");
});

test("a question no page answers in full gets the pages with some of its words, and the text says so first", async () => {
  // Found live: "whats the best racial class for warlock on horde" gave "No evidence found".
  const some = await answerSources(await seed(), { question: "whats the best warchief for horde mains", limit: 8 }, null, null);
  expect(some.someWords).toBe(true);
  expect(some.evidence.map((e) => e.source.url)).toContain("https://example.test/thrall");
  expect(formatAnswerSources(some, false).startsWith(SOME_WORDS)).toBe(true);
  const full = await answerSources(await seed(), { question: "Who is Thrall?", limit: 8 }, null, null);
  expect(full.someWords).toBeUndefined();
  expect(formatAnswerSources(full, false)).not.toContain(SOME_WORDS);
});

test("further reading links to Warcraft Wiki with the question encoded and skips empty questions", () => {
  expect(furtherReading("Thrall & Jaina")).toEqual([{
    site: "Warcraft Wiki", url: "https://warcraft.wiki.gg/index.php?search=Thrall%20%26%20Jaina",
  }]);
  expect(furtherReading("   ")).toEqual([]);
});

test.each(["Which bosses are in Deadmines?", "¿Qué jefes hay en Deadmines?"])("a named dungeon keeps its own archive context, not musical or pet-battle search matches: %s", async (question) => {
  const db = openDb(":memory:");
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
    row("mine", "Deadmines", "The Deadmines are old mines beneath Westfall."),
    row("musical", "Welcome to the Deadmines", "The bosses in Deadmines sing in a musical."),
    row("pets", "Deadmines: Pet Edition", "The bosses in Deadmines are pet battle opponents."),
  ]);
  const files = { build: "test-build", extractedAt: null, facts: [{ kind: "instance" as const, name: "Deadmines", claim: "The files name a dungeon encounter." }] };
  const answer = await answerSources(db, { question, limit: 8 }, null, null, files);
  expect(answer.evidence.filter((piece) => piece.kind === "lore").map((piece) => piece.source.title)).toEqual(["Deadmines"]);
  expect(answer.evidence[0].kind).toBe("files");
  expect(answer.unavailable?.predicate).toBe("bosses");
  expect(formatAnswerSources(answer, false)).toContain("Archive lore is historical context");
  db.close();
});

test.each([
  "What level is Tallowfang in Everloot's recorded data?",
  "¿De qué nivel es Tallowfang según los datos registrados?",
  "¿Qué nivel tiene Tallowfang actualmente?",
  "¿Cuál es el nivel actual de Tallowfang?",
])("only current evidence can answer the level requested by %s", async (question) => {
  const db = openDb(":memory:");
  try {
    await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
      row("tallowfang", "Tallowfang", "A level 28 elite worg."),
    ]);
    const args = { question, limit: 3 };
    const gap = await answerSources(db, args, null, null);
    expect(gap.evidence).toMatchObject([{ kind: "lore", claim: "Tallowfang: A level 28 elite worg.", asOf: "2023-11-13" }]);
    expect(gap.unavailable?.predicate).toBe("level");

    const files = { build: "synthetic-current", extractedAt: "2026-12-18", facts: [
      { kind: "boss" as const, name: "Tallowfang", claim: "Tallowfang: a level 11 creature." },
    ] };
    const current = await answerSources(db, args, null, null, files);
    expect(current.unavailable).toBeUndefined();
    expect(current.evidence).toMatchObject([
      { kind: "files", claim: "Tallowfang: a level 11 creature.", asOf: "2026-12-18" },
      { kind: "lore", claim: "Tallowfang: A level 28 elite worg.", asOf: "2023-11-13" },
    ]);
    expect(formatAnswerSources(current, false)).toContain("[game files, found in game files and unconfirmed] Tallowfang: a level 11 creature.");
  } finally { db.close(); }
});

test("question and game-name words do not introduce unrelated archive or curated evidence", async () => {
  const db = openDb(":memory:");
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
    row("edwin", "Edwin VanCleef", "Edwin VanCleef led the Stonemasons."),
    row("what", "What Aspects Fear", "What Aspects Fear is an unrelated book."),
  ]);
  await replaceSourceRows(db, "curated", ["lore_page"], [row("launch", "Forever launch", "Forever launches on a stated date.")]);
  const answer = await answerSources(db, { question: "What drops from Edwin VanCleef in Forever?", limit: 8 }, null, null);
  expect(answer.evidence.map((piece) => piece.source.title)).toEqual(["Edwin VanCleef"]);
  db.close();
});

test("unavailable is separate from evidence and preserves the empty answer", async () => {
  const db = openDb(":memory:");
  const answer = await answerSources(db, { question: "price of Synthetic Missing", limit: 1 }, null, null);
  expect(answer.evidence).toEqual([]);
  expect(answer).toMatchObject({ unavailable: { predicate: "price", message: expect.stringContaining("market_value / auction_history") } });
  expect(formatAnswerSources(answer, false)).toContain("No evidence found");
  expect(formatAnswerSources(answer, false)).toContain("answer_sources has no permitted evidence");
  db.close();
});

test("observed facts and missing predicates both respect a one-piece limit", async () => {
  const result = await answerSources(await seed(), { question: "price of Peacebloom and Forest Spider", limit: 1 }, facts(), null);
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence.every((e) => e.source.title !== "Everloot data policy")).toBe(true);
  expect(result.unavailable?.predicate).toBe("price");
});

test.each([
  ["how do I get Synthetic Horse", "Synthetic Horse", "a mount, taught by spell 42", "mount"],
  ["¿Cómo consigo Synthetic Medal?", "Synthetic Medal", "an achievement, criteria 3", "achievement"],
  ["what is Hidden: BETA Survey - Level 30", "Hidden: BETA Survey - Level 30", "an achievement, criteria 3", "achievement"],
  ["what level do I need to ride Synthetic Horse", "Synthetic Horse", "a mount, riding skill 75", "mount"],
])("answer_sources does not mark available or unasked predicates unavailable: %s", async (question, name, description, kind) => {
  const db = openDb(":memory:");
  const result = await answerSources(db, { question, limit: 1 }, null, null, { build: "test", extractedAt: null, facts: [{ kind: kind as "mount" | "achievement", name, claim: `${name}: ${description}.` }] });
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0].kind).toBe("files");
  expect(result.unavailable).toBeUndefined();
  db.close();
});

test.each(["Thrall and Peacebloom", "where do I learn Mining", "What is Thrall"])("parallel lookups preserve the full answer: %s", async (question) => {
  const db = await seed();
  try {
    const answer = await answerSources(db, { question, limit: 3 }, null, null);
    expect({ answer, text: formatAnswerSources(answer, false) }).toMatchSnapshot();
  } finally { db.close(); }
});

test("Where is the Deadmines entrance? The files' entrance answers it; lore pages that only mention the entrance stay out", async () => {
  const db = openDb(":memory:");
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [
    row("kobold", "Kobold Digger (Deadmines)", "Kobold Diggers are kobolds found within the entrance section of the Deadmines."),
    row("vanessa", "A Note from Vanessa", "A note found at the entrance door of the ship's cabin of Ironclad Cove in Deadmines."),
  ]);
  const files = { build: "test-build", extractedAt: null, facts: [{ kind: "instance" as const, name: "Deadmines", claim: "Deadmines: a dungeon, level 16, entered from Westfall at 38.2, 77.5." }] };
  const answer = await answerSources(db, { question: "Where is the Deadmines entrance?", limit: 3 }, null, null, files);
  expect(answer.evidence.map((piece) => piece.kind)).toEqual(["files"]);
  expect(answer.evidence[0]!.claim).toContain("entered from Westfall at 38.2, 77.5");
  db.close();
});
