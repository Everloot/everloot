import { describe, it, expect } from "vitest";
import profile from "./fixtures/character.json";
import equipment from "./fixtures/equipment.json";
import noLevel from "./fixtures/equipment-no-level.json";
import tooltipEquipment from "./fixtures/equipment-tooltip.json";
import pvp from "./fixtures/pvp.json";
import guild from "./fixtures/guild.json";
import roster from "./fixtures/roster.json";
import {
  characterSlug,
  guildSlugFromHref,
  parseCharacter,
  parseGuild,
} from "./parse.js";
import { doubts, enoughKnown, gearNumbers, provenGear, provenWrong, storedGearNumbers, type WornLevel } from "./gear.js";
it("preserves a valid in-game crest and ignores malformed optional crest data", () => {
  const color = { rgba: { r: 10, g: 20, b: 30, a: 1 } };
  const crest = { emblem: { id: 1, color }, border: { id: 2, color }, background: { color } };
  expect(parseGuild({ ...guild, crest }, roster, null).guild.crest).toEqual(crest);
  expect(parseGuild({ ...guild, crest: { emblem: { id: -1 } } }, roster, null).guild.crest).toBeUndefined();
});
it("slug helpers", () => {
  expect(characterSlug("Ember", "Vale")).toBe("ember-vale");
  expect(guildSlugFromHref(profile.guild.key.href)).toBe("copper-owls");
});
it("parses the character row", () => {
  expect(parseCharacter(profile, equipment, pvp, "date", "ember-vale")).toEqual(
    {
      slug: "ember-vale",
      character_id: 900001,
      name: "Ember",
      surname: "Vale",
      level: 60,
      ruleset_id: 1,
      ruleset: "PvP",
      race_id: 8,
      race: "Troll",
      class_id: 3,
      class: "Hunter",
      faction: "Horde",
      gender: "MALE",
      guild_slug: "copper-owls",
      guild_name: "Copper Owls",
      guild_id: 900010,
      last_login: new Date(profile.last_login_timestamp).toISOString(),
      equipped_item_level: 57,
      average_item_level: 59,
      item_level: 57,
      gear_score: 57,
      honorable_kills: 15,
      pvp_rank: 0,
      equipment: equipment.equipped_items.map((e) => ({
        slot: e.slot.type,
        item_id: e.item.id,
        name: e.name,
        level: e.level.value,
        quality: e.quality.type,
        inventory_type: e.inventory_type.type,
      })),
      last_modified: "date",
    },
  );
});
it("parses guild and members", () => {
  const r = parseGuild(guild, roster, null);
  expect(r.guild).toEqual({
    slug: "copper-owls",
    guild_id: 900010,
    name: "Copper Owls",
    faction: "Horde",
    ruleset_id: 1,
    ruleset: "PvP",
    member_count: 12,
    created_at: new Date(guild.created_timestamp).toISOString(),
    last_modified: null,
  });
  expect(r.members[0]).toEqual({
    character_slug: "ember-vale",
    name: "Ember",
    surname: "Vale",
    level: roster.members[0].character.level,
    class_id: roster.members[0].character.playable_class.id,
    race_id: roster.members[0].character.playable_race.id,
    rank: roster.members[0].rank,
  });
});
it("rejects bad payloads", () => {
  expect(() => parseCharacter({}, {}, {}, null)).toThrow();
});
const item = (slot: string, type: string, level = 60, id = 1) => ({
  slot: { type: slot },
  inventory_type: { type },
  level: { value: level },
  item: { id },
  name: "Invented item",
  quality: { type: "RARE" },
});
it("uses the 17 slot weights", () => {
  const slots = [
    "HEAD",
    "NECK",
    "SHOULDER",
    "CHEST",
    "WAIST",
    "LEGS",
    "FEET",
    "WRIST",
    "HANDS",
    "FINGER_1",
    "FINGER_2",
    "TRINKET_1",
    "TRINKET_2",
    "BACK",
    "MAIN_HAND",
    "OFF_HAND",
    "RANGED",
  ];
  const types = [
    "HEAD",
    "NECK",
    "SHOULDER",
    "CHEST",
    "WAIST",
    "LEGS",
    "FEET",
    "WRIST",
    "HAND",
    "FINGER",
    "FINGER",
    "TRINKET",
    "TRINKET",
    "CLOAK",
    "WEAPONMAINHAND",
    "SHIELD",
    "RANGED",
  ];
  // Full kit 17*60/17 and 512*60/512; lone head floor(60/17), floor(44*60/512).
  expect(
    gearNumbers(slots.map((s, i) => item(s, types[i], 60, i + 1))),
  ).toEqual({ item_level: 60, gear_score: 60 });
  expect(gearNumbers([item("HEAD", "HEAD")])).toEqual({
    item_level: 3,
    gear_score: 5,
  });
});
it("an equipped item Blizzard gives no level is kept with none and left out of the numbers", () => {
  // Seen 2026-11-17: a common head item (4491) came without `level`, and the whole character failed validation.
  const items = equipment.equipped_items.map((i) => (i.slot.type === "HEAD" ? { ...i, level: undefined } : i));
  const row = parseCharacter(profile, { ...equipment, equipped_items: items }, pvp, "date", "ember-vale");
  expect(row.equipment.find((e) => e.slot === "HEAD")?.level).toBeNull();
  expect(row.equipment.filter((e) => e.level === null)).toHaveLength(1);
  // Ranked levels without the head's 51 sum to 924 (the two-hander's 63 fills the off hand), over the 16 known slots:
  // floor(924 / 16) = 57, not floor(924 / 17) = 54, which counted the unknown head as an empty slot (#2184).
  expect(row.item_level).toBe(57);
  expect(parseCharacter(profile, equipment, pvp, "date", "ember-vale").item_level).toBe(57);
  expect(row.gear_score).toBeGreaterThan(gearNumbers(items.filter((i) => i.slot.type !== "HEAD")).gear_score!);
});
it("two hands, ignored shirt, empty set", () => {
  expect(
    gearNumbers([
      item("MAIN_HAND", "TWOHWEAPON"),
      item("SHIRT", "BODY", 90, 2),
    ]),
  ).toEqual({ item_level: 7, gear_score: 5 });
  expect(gearNumbers([])).toEqual({ item_level: null, gear_score: null });
});

it("decodes guild slugs without changing guild display names", () => {
  for (const slug of ["Zw\u00f6lf-Ritter", "Zw%C3%B6lf-Ritter"])
    expect(guildSlugFromHref(`https://example.test/guild/${slug}?x=1`)).toBe(
      "zw\u00f6lf-ritter",
    );
  const row = parseCharacter(
    {
      ...profile,
      guild: {
        ...profile.guild,
        name: "Zw\u00f6lf Ritter",
        key: { href: "https://example.test/guild/Zw%C3%B6lf-Ritter" },
      },
    },
    equipment,
    pvp,
    null,
    "ember-vale",
  );
  expect(row.guild_name).toBe("Zw\u00f6lf Ritter");
  expect(row.guild_slug).toBe("zw\u00f6lf-ritter");
});
it.each([undefined, null, "", " "])(
  "skips a profile with surname %s",
  (surname) => {
    expect(() =>
      parseCharacter(
        { ...profile, surname },
        equipment,
        pvp,
        null,
        "ember-vale",
      ),
    ).toThrow("no_surname");
  },
);
it("keeps the API slug, including Unicode and single words", () => {
  expect(
    parseCharacter(
      { ...profile, slug: "\u00c9mber7" },
      equipment,
      pvp,
      null,
      "wrong-guess",
    ).slug,
  ).toBe("\u00e9mber7");
});
it.each(["bad%20slug", "bad--slug", "bad-", "x".repeat(65)])(
  "skips invalid slug %s",
  (slug) => {
    expect(() =>
      parseCharacter({ ...profile, slug }, equipment, pvp, null, "ember-vale"),
    ).toThrow("invalid_slug");
  },
);
it("skips individual roster members without a surname or valid slug", () => {
  const members = [
    ...roster.members,
    ...[undefined, null, "", " "].map((surname) => ({
      ...roster.members[0],
      character: { ...roster.members[0].character, surname },
    })),
    {
      ...roster.members[0],
      character: { ...roster.members[0].character, slug: "bad--slug" },
    },
  ];
  const parsed = parseGuild(guild, { members }, null);
  expect(parsed.members).toHaveLength(2);
  expect(parsed.skipped).toEqual({ no_surname: 5, invalid_slug: 1 });
});
it("every captured inventory type produces a score in its real slot", () => {
  for (const e of equipment.equipped_items.filter(
    (e) => !["SHIRT", "TABARD", "AMMO"].includes(e.slot.type),
  ))
    expect(gearNumbers([e]).gear_score).not.toBeNull();
});

it.each([
  ["HEAD", "HEAD", 5],
  ["NECK", "NECK", 2],
  ["SHOULDER", "SHOULDER", 3],
  ["CHEST", "CHEST", 5],
  ["WAIST", "WAIST", 3],
  ["LEGS", "LEGS", 5],
  ["FEET", "FEET", 3],
  ["WRIST", "WRIST", 2],
  ["HANDS", "HAND", 3],
  ["HAND", "HAND", 3],
  ["FINGER_1", "FINGER", 2],
  ["FINGER_2", "FINGER", 2],
  ["TRINKET_1", "TRINKET", 3],
  ["TRINKET_2", "TRINKET", 3],
  ["BACK", "CLOAK", 2],
  ["MAIN_HAND", "WEAPONMAINHAND", 2],
  ["OFF_HAND", "SHIELD", 2],
  ["RANGED", "RANGED", 1],
] as const)(
  "maps real slot %s with its hand-computed weight",
  (slot, type, expected) => {
    expect(gearNumbers([item(slot, type)])).toEqual({
      item_level: 3,
      gear_score: expected,
    });
  },
);
it.each([
  ["SHIRT", "BODY"],
  ["TABARD", "TABARD"],
  ["AMMO", "AMMO"],
])("ignores unranked slot %s", (slot, type) => {
  expect(gearNumbers([item(slot, type)])).toEqual({
    item_level: null,
    gear_score: null,
  });
});

it("uses the slot for scoring, with the sole two-handed main-hand exception", () => {
  expect(gearNumbers([item("RANGED", "RELIC")])).toEqual({
    item_level: 3,
    gear_score: 1,
  });
  expect(gearNumbers([item("RANGED", "UNRECOGNISED")])).toEqual({
    item_level: 3,
    gear_score: 1,
  });
  expect(gearNumbers([item("HANDS", "RELIC")])).toEqual({
    item_level: 3,
    gear_score: 3,
  });
  expect(gearNumbers([item("MAIN_HAND", "TWOHWEAPON")])).toEqual({
    item_level: 7,
    gear_score: 5,
  });
});

// Blizzard's Forever equipment answer of 2026-11-27 (mognu-vrot, EU, links trimmed): no item has `level`, and the
// profile summary has no equipped or average item level either.
const liveProfile = { ...profile, equipped_item_level: undefined, average_item_level: undefined };
// The row the armory stored before: every slot's level from an earlier read.
const storedLevels: Record<string, number> = {
  HEAD: 63, NECK: 63, SHOULDER: 65, SHIRT: 1, CHEST: 62, WAIST: 65, LEGS: 66, FEET: 60, WRIST: 61, HANDS: 55,
  FINGER_1: 65, FINGER_2: 63, TRINKET_1: 63, TRINKET_2: 60, BACK: 65, MAIN_HAND: 66, RANGED: 66, AMMO: 60,
};
const stored = {
  item_level: 61, gear_score: 61.4, equipped_item_level: 62, average_item_level: 62,
  equipment: noLevel.equipped_items.map((i) => ({ slot: i.slot.type, item_id: i.item.id, level: storedLevels[i.slot.type] })),
};

it("before: a re-read of the live answer, with nothing kept, has no item level at all", () => {
  const row = parseCharacter(liveProfile, noLevel, pvp, "date", "ember-vale");
  expect(row.equipment.every((e) => e.level === null)).toBe(true);
  expect(row.item_level).toBeNull();
});
it("a re-read keeps each item's stored level when the same item is in the same slot, and the numbers from them", () => {
  const row = parseCharacter(liveProfile, noLevel, pvp, "date", "ember-vale", { stored });
  expect(row.equipment.find((e) => e.slot === "SHOULDER")?.level).toBe(65);
  expect(row.equipment.every((e) => e.level !== null)).toBe(true);
  const withLevels = noLevel.equipped_items.map((i) => ({ ...i, level: { value: storedLevels[i.slot.type] } }));
  expect({ item_level: row.item_level, gear_score: row.gear_score }).toEqual(gearNumbers(withLevels));
  expect(row.item_level).toBeGreaterThan(0);
  // Blizzard's own numbers, absent from the summary now, keep their stored values rather than going blank.
  expect(row.equipped_item_level).toBe(62);
  expect(row.average_item_level).toBe(62);
});
it("a swapped item takes the game files' level for its id, else none; a level Blizzard sends always wins", () => {
  const swapped = { ...noLevel, equipped_items: noLevel.equipped_items.map((i) => (i.slot.type === "HEAD" ? { ...i, item: { id: 999001 } } : i)) };
  const files = (id: number) => (id === 999001 ? 58 : null);
  expect(parseCharacter(liveProfile, swapped, pvp, "date", "ember-vale", { stored, fileLevel: files }).equipment.find((e) => e.slot === "HEAD")?.level).toBe(58);
  expect(parseCharacter(liveProfile, swapped, pvp, "date", "ember-vale", { stored }).equipment.find((e) => e.slot === "HEAD")?.level).toBeNull();
  const sent = { ...noLevel, equipped_items: noLevel.equipped_items.map((i) => (i.slot.type === "SHOULDER" ? { ...i, level: { value: 70 } } : i)) };
  expect(parseCharacter(liveProfile, sent, pvp, "date", "ember-vale", { stored }).equipment.find((e) => e.slot === "SHOULDER")?.level).toBe(70);
});
it("a level from the game files is stored as theirs, stays so on later refreshes, and goes when Blizzard sends one", () => {
  const swapped = { ...noLevel, equipped_items: noLevel.equipped_items.map((i) => (i.slot.type === "HEAD" ? { ...i, item: { id: 999001 } } : i)) };
  const head = (row: { equipment: { slot: string; level: number | null; level_source?: string }[] }) => row.equipment.find((e) => e.slot === "HEAD")!;
  const first = parseCharacter(liveProfile, swapped, pvp, "date", "ember-vale", { stored, fileLevel: (id: number) => (id === 999001 ? 58 : null) });
  expect(head(first)).toMatchObject({ level: 58, level_source: "files" });
  // Only that item: a level Blizzard once sent has no mark, nor has an item with no level.
  expect(first.equipment.filter((e) => "level_source" in e)).toHaveLength(1);
  // The next refresh keeps the stored level with its mark, though the files are not asked again.
  const second = parseCharacter(liveProfile, swapped, pvp, "date", "ember-vale", { stored: JSON.parse(JSON.stringify(first)) });
  expect(head(second)).toMatchObject({ level: 58, level_source: "files" });
  const sent = { ...swapped, equipped_items: swapped.equipped_items.map((i) => (i.slot.type === "HEAD" ? { ...i, level: { value: 61 } } : i)) };
  const third = head(parseCharacter(liveProfile, sent, pvp, "date", "ember-vale", { stored: JSON.parse(JSON.stringify(second)) }));
  expect(third.level).toBe(61);
  expect(third).not.toHaveProperty("level_source");
});
it("when no level can be found for any item, the stored item level and Gear Score are kept, never written as nothing", () => {
  const all = { ...noLevel, equipped_items: noLevel.equipped_items.map((i) => ({ ...i, item: { id: i.item.id + 5_000_000 } })) };
  const row = parseCharacter(liveProfile, all, pvp, "date", "ember-vale", { stored });
  expect(row.equipment.every((e) => e.level === null)).toBe(true);
  expect({ item_level: row.item_level, gear_score: row.gear_score }).toEqual({ item_level: 61, gear_score: 61.4 });
  // A stored row of another shape is ignored, not fatal.
  expect(parseCharacter(liveProfile, noLevel, pvp, "date", "ember-vale", { stored: { equipment: "broken" } }).item_level).toBeNull();
});
const KIT = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "WRIST", "HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2", "MAIN_HAND", "OFF_HAND", "RANGED"];
/** A full kit of 17 where only the first `known` slots have a level of 60. */
const kit = (known: number): WornLevel[] => KIT.map((slot, i) => ({ slot, level: i < known ? 60 : null, inventory_type: slot }));
const good = { item_level: 61, gear_score: 61, equipped_item_level: 62, equipment: kit(17) };
const partial = { item_level: 7, gear_score: 7, equipped_item_level: 62, equipment: kit(2) };
it("one item with a level and the rest without: the last good numbers stay, else none is stored (#2184)", () => {
  const one = { ...noLevel, equipped_items: noLevel.equipped_items.map((i) => ({ ...i, item: { id: i.item.id + 5_000_000 }, ...(i.slot.type === "SHOULDER" ? { level: { value: 65 } } : {}) })) };
  const read = (known?: unknown) => { const r = parseCharacter(liveProfile, one, pvp, "date", "ember-vale", { stored: known }); return { item_level: r.item_level, gear_score: r.gear_score }; };
  expect(read()).toEqual({ item_level: null, gear_score: null });
  expect(read(stored)).toEqual({ item_level: 61, gear_score: 61.4 });
});
it("stores numbers from 12 known slots, over those slots only; 11 are too few", () => {
  expect(storedGearNumbers(kit(12))).toEqual({ item_level: 60, gear_score: 60 });
  expect(storedGearNumbers(kit(11))).toEqual({ item_level: null, gear_score: null });
  expect(storedGearNumbers(kit(11), good)).toEqual({ item_level: 61, gear_score: 61 });
  // Eleven of 60 cannot give 7, and are too few for a better number: there is none until a later read.
  expect(storedGearNumbers(kit(11), partial)).toEqual({ item_level: null, gear_score: null });
});
it("a number the worn gear proves wrong is emptied when too few levels are known for a better one (#2184)", () => {
  // Three of 60 and fourteen unknown: with those at level 1 it is still (180 + 14) / 17 = 11, so a stored 7 cannot be right.
  const worn = kit(3), least = provenGear(worn).lowest;
  expect(least.item_level).toBe(11);
  expect(storedGearNumbers(worn, { item_level: 7, gear_score: 7 })).toEqual({ item_level: null, gear_score: null });
  expect(doubts({ ...partial, equipment: worn }, worn)).toEqual([]);
  // Each on its own, and only below the least: the least itself, or anything above it, may be right.
  expect(storedGearNumbers(worn, { item_level: 7, gear_score: 40 })).toEqual({ item_level: null, gear_score: 40 });
  expect(storedGearNumbers(worn, { item_level: 40, gear_score: 0 })).toEqual({ item_level: 40, gear_score: null });
  expect(storedGearNumbers(worn, least)).toEqual(least);
  expect(storedGearNumbers(worn, { item_level: 10, gear_score: least.gear_score! - 1 })).toEqual({ item_level: null, gear_score: null });
  // It stays none while too little is known, and the first read that knows enough gives the number.
  const none = { item_level: null, gear_score: null };
  expect(storedGearNumbers(kit(0), none)).toEqual(none);
  expect(storedGearNumbers(kit(12), none)).toEqual({ item_level: 60, gear_score: 60 });
});
it("a stored number stays while the worn gear can give it; only one the gear cannot give is replaced", () => {
  const worn = (known: number, level: number) => KIT.map((slot, i) => ({ slot, level: i < known ? level : null, inventory_type: slot }));
  const last = (item_level: number) => ({ ...good, item_level, gear_score: item_level });
  // Twelve slots of 50, and five replacements of 100 the read does not know: the right 64 is above the known average.
  expect(storedGearNumbers(worn(12, 50), last(64))).toEqual({ item_level: 64, gear_score: 64 });
  // Five unknown ones of 40 make a right 47, below the known average of 50.
  expect(storedGearNumbers(worn(12, 50), last(47))).toEqual({ item_level: 47, gear_score: 47 });
  // Two known items of 60 gave 7: with twelve known, no level of the other five gives less than 42.
  expect(storedGearNumbers(worn(12, 60), last(7))).toEqual({ item_level: 60, gear_score: 60 });
  // 42 is what twelve of 60 gave with the rest counted 0, and also what five level-1 items truly give: it stays, for a person.
  expect(storedGearNumbers(worn(12, 60), last(42)).item_level).toBe(42);
  expect(doubts({ ...last(42), equipment: worn(12, 60) }, worn(12, 60))).toContain("item_level: equals a total that counts unknown items as 0");
  // Six of 6 are truly 2; with one of them unknown the known slots alone average 1.
  const six = worn(5, 6).slice(0, 6);
  expect(storedGearNumbers(six, last(2))).toEqual({ item_level: 2, gear_score: 2 });
  expect(storedGearNumbers(six)).toMatchObject({ item_level: 1 });
});
it("a right total that rounds the same as a partial one is never emptied by a read", () => {
  const item = (slot: string, level: number | null) => ({ slot, level, inventory_type: slot });
  const first = [item("HEAD", 40), item("NECK", 1)];
  const right = gearNumbers(first.map((i) => ({ slot: { type: i.slot }, item: { id: 0 }, name: "", level: { value: i.level! }, quality: { type: "" }, inventory_type: { type: i.slot } })));
  expect(right).toEqual({ item_level: 2, gear_score: 3 });
  // The neck is replaced by one with no known level: the 2 and 3 stay.
  const second = [item("HEAD", 40), item("NECK", null)];
  const kept = storedGearNumbers(second, right);
  expect(kept).toEqual(right);
  // Then every other slot is filled too: a full kit with a 40 in it cannot give less than 3, so the old numbers are wrong now.
  const third = KIT.map((slot) => item(slot, slot === "HEAD" ? 40 : null));
  expect(provenGear(third).lowest.item_level).toBe(3);
  expect(storedGearNumbers(third, kept).item_level).toBeNull();
});
it("a truly low kit and a light kit keep their numbers: an empty slot is empty, not unknown", () => {
  const low = KIT.map((slot) => ({ slot, level: 5, inventory_type: slot }));
  expect(storedGearNumbers(low, good)).toEqual({ item_level: 5, gear_score: 5 });
  const light = low.slice(0, 3);
  expect(storedGearNumbers(light)).toEqual({ item_level: 0, gear_score: 0 });
  // Nothing known at all among the worn items is never a 0, however few they are.
  expect(storedGearNumbers(light.map((i) => ({ ...i, level: null })))).toEqual({ item_level: null, gear_score: null });
  expect(storedGearNumbers([])).toEqual({ item_level: null, gear_score: null });
  // A shirt without a level is not a ranked slot, so it changes nothing.
  expect(storedGearNumbers([...low, { slot: "SHIRT", level: null, inventory_type: "BODY" }])).toEqual({ item_level: 5, gear_score: 5 });
});
it("a two-hander with no level leaves both hands out", () => {
  const two = kit(17).filter((i) => i.slot !== "OFF_HAND").map((i) => (i.slot === "MAIN_HAND" ? { ...i, level: null, inventory_type: "TWOHWEAPON" } : i));
  expect(storedGearNumbers(two)).toEqual({ item_level: 60, gear_score: 60 });
});
it("the item level and the Gear Score are checked apart: a fitting 3 does not keep a wrong Gear Score", () => {
  // Head 58 and neck 5 are 3 and 5. The neck counted as 0 gave 3 and 4, but even a neck of 1 needs a Gear Score of 5.
  const worn = [{ slot: "HEAD", level: 58, inventory_type: "HEAD" }, { slot: "NECK", level: null, inventory_type: "NECK" }];
  expect(storedGearNumbers(worn, { item_level: 3, gear_score: 4 })).toEqual({ item_level: 3, gear_score: 5 });
  // Neither is worked out from the other, which may be an older kit's: the known slots alone give the new one.
  expect(storedGearNumbers(kit(12), { item_level: 45, gear_score: 7 })).toEqual({ item_level: 45, gear_score: 60 });
  expect(storedGearNumbers(kit(12), { item_level: 7, gear_score: 48 })).toEqual({ item_level: 60, gear_score: 48 });
});
it("a number from older gear says nothing about new gear: the other one is worked out from the known items alone", () => {
  const item = (slot: string, level: number | null) => ({ slot, level, inventory_type: slot });
  // Head, chest and legs of 60 were 10 and 15. Now a ring, a main hand and an off hand of 70 and a ranged item of 60: 15 and 10.
  const old = { item_level: 10, gear_score: 15 };
  const now = (ranged: number | null) => [item("FINGER_1", 70), item("MAIN_HAND", 70), item("OFF_HAND", 70), item("RANGED", ranged)];
  expect(storedGearNumbers(now(60), old)).toEqual({ item_level: 15, gear_score: 10 });
  // The ranged item's level is not known: 10 is impossible for the new gear, and the old Gear Score of 15 is no hint.
  const read = storedGearNumbers(now(null), old);
  expect(read).toEqual({ item_level: Math.floor(210 / 16), gear_score: 15 });
  expect(storedGearNumbers(now(null), { ...old, gear_score: 500 }).item_level).toBe(read.item_level);
  expect(doubts({ ...old, equipment: now(null) }, now(null)).map((d) => d.split(":")[0])).toEqual(["gear_score"]);
  // The next read that knows every level settles both.
  expect(storedGearNumbers(now(60), read)).toEqual({ item_level: 15, gear_score: 10 });
});
it("a stored number is not emptied because the worn gear gives no score; with nothing ranked worn there is none", () => {
  expect(storedGearNumbers([], good)).toEqual({ item_level: null, gear_score: null });
  // A two-hander beside an off hand gives no Gear Score: the last one stays, and is listed.
  const odd = [{ slot: "MAIN_HAND", level: 60, inventory_type: "TWOHWEAPON" }, { slot: "OFF_HAND", level: 60, inventory_type: "SHIELD" }];
  expect(storedGearNumbers(odd, { item_level: 7, gear_score: 5 })).toEqual({ item_level: 7, gear_score: 5 });
  expect(doubts({ item_level: 7, gear_score: 5, equipment: odd }, odd).filter((d) => d.startsWith("item_level"))).toEqual([]);
  expect(doubts({ item_level: 7, gear_score: 5, equipment: odd }, odd)).toHaveLength(1);
});

/** Every item level known, the kit's right numbers; `hide` makes all but the first `known` unknown. */
const TRUE_KITS: Record<string, number[]> = {
  "a full kit of 60": Array(17).fill(60),
  "a full kit of 5": Array(17).fill(5),
  "twelve of 60 and five of 2": [...Array(12).fill(60), ...Array(5).fill(2)],
  "twelve of 50 and five of 100": [...Array(12).fill(50), ...Array(5).fill(100)],
  "a head of 40 and a neck of 1": [40, 1],
  "a head of 58 and a neck of 5": [58, 5],
  "a head of 40 and six of 1": [40, 1, 1, 1, 1, 1, 1],
  "six of 6": Array(6).fill(6),
};
describe("the stored numbers under every mix of known levels, Blizzard's number and stored numbers (#2184)", () => {
  const nums = (worn: WornLevel[]) => gearNumbers(worn.filter((i) => i.level != null).map((i) => ({ slot: { type: i.slot }, item: { id: 0 }, name: "", level: { value: i.level! }, quality: { type: "" }, inventory_type: { type: i.slot } })));
  for (const [name, levels] of Object.entries(TRUE_KITS)) {
    it(name, () => {
      const all = levels.map((level, i) => ({ slot: KIT[i], level, inventory_type: KIT[i] }));
      const right = nums(all);
      let kept = 0, fixed = 0, emptied = 0, flagged = 0;
      for (let known = 0; known <= all.length; known++) {
        const worn: WornLevel[] = all.map((i, k) => (k < known ? i : { ...i, level: null }));
        // Right; a total from the known items alone, and from an earlier read that knew fewer; right item level only.
        const zeroed = Array.from({ length: known }, (_, k) => nums(all.slice(0, k + 1)));
        for (const wrong of [null, ...zeroed, ...zeroed.map((z) => ({ ...right, gear_score: z.gear_score }))]) {
          for (const blizzard of [right.item_level, 62, null]) {
            const stored = { ...(wrong ?? right), equipped_item_level: blizzard, equipment: worn };
            const after = storedGearNumbers(worn, stored), why = doubts(stored, worn), at = `${known} known, ${JSON.stringify(stored).slice(0, 60)}`;
            if (known === all.length) { expect(after, at).toEqual(right); expect(why, at).toEqual([]); continue; }
            for (const m of ["item_level", "gear_score"] as const) {
              // Every number that stays while a level is unknown is listed, right or wrong; a replaced or emptied one is not.
              expect(why.some((d) => d.startsWith(m)), at).toBe(after[m] === stored[m]);
              // A right number never changes, whatever else is wrong.
              if (stored[m] === right[m]) { expect(after[m], at).toBe(right[m]); kept++; continue; }
              if (after[m] !== stored[m]) {
                // It changed: no gear with these items gives the old number. There is a new one when enough is known, else none.
                expect(after[m] !== null, at).toBe(enoughKnown(worn));
                expect(stored[m]!, at).toBeLessThan(nums(worn.map((i) => ({ ...i, level: i.level ?? 1 })))[m]!);
                if (after[m] === null) emptied++; else fixed++;
              } else flagged++;
            }
          }
        }
      }
      expect(kept).toBeGreaterThan(0);
      if (name === "a full kit of 60") expect(Math.min(fixed, emptied, flagged)).toBeGreaterThan(0);
    });
  }
});
it("after a change of gear, each number depends on the worn items and its own old value only (#2184)", () => {
  const nums = (worn: WornLevel[]) => storedGearNumbers(worn);
  const kits = Object.values(TRUE_KITS).map((levels) => levels.map((level, i): WornLevel => ({ slot: KIT[i], level, inventory_type: KIT[i] })));
  let changed = 0, emptied = 0, stayed = 0;
  for (const before of kits) for (const now of kits) for (let known = 0; known <= now.length; known++) for (const fromEnd of [false, true]) {
    // The first or the last items' levels are the unknown ones.
    const worn = now.map((i, k) => ((fromEnd ? k >= now.length - known : k < known) ? i : { ...i, level: null }));
    const old = nums(before), after = storedGearNumbers(worn, old), proof = provenGear(worn), right = nums(now);
    for (const [m, other] of [["item_level", "gear_score"], ["gear_score", "item_level"]] as const) {
      // The other number, from the older gear, changes nothing here.
      for (const n of [null, 0, 7, 61, 500]) expect(storedGearNumbers(worn, { ...old, [other]: n })[m]).toBe(after[m]);
      if (known === now.length) { expect(after[m]).toBe(right[m]); continue; }
      if (after[m] === old[m]) { stayed++; continue; }
      expect(provenWrong(old[m]!, proof, m)).toBe(true);
      expect(after[m] !== null).toBe(enoughKnown(worn));
      expect(after[m]).toBe(storedGearNumbers(worn)[m]);
      if (after[m] === null) emptied++; else changed++;
    }
  }
  expect(Math.min(changed, emptied, stayed)).toBeGreaterThan(50);
});
it("a stored number that stays without proof is listed for a person, with the reason", () => {
  expect(doubts(partial, partial.equipment)).toEqual(["item_level: equals a total that counts unknown items as 0", "item_level: Blizzard's item level is missing or over twice as high"]);
  // Settled by the gear, replaced, or emptied (its Gear Score of 7 above, and both beside eleven of 60): nothing left to decide.
  expect(doubts(partial, kit(11))).toEqual([]);
  expect(doubts(partial, kit(17))).toEqual([]);
  expect(doubts(partial, kit(12))).toEqual([]);
  // Good numbers beside no levels at all: nothing speaks against them, but nothing proves them either.
  const open = (m: string) => `${m}: some item levels are unknown, so it could not be checked`;
  expect(doubts({ ...good, equipment: kit(0) }, kit(0))).toEqual([open("item_level"), open("gear_score")]);
  expect(doubts({ ...good, equipped_item_level: null, average_item_level: 62, equipment: kit(0) }, kit(0))).toEqual([open("item_level"), open("gear_score")]);
  expect(doubts({ ...good, equipped_item_level: null, equipment: kit(0) }, kit(0))).toEqual(["item_level: Blizzard's item level is missing or over twice as high", open("gear_score")]);
  // No gear gives a Gear Score of 7 beside an item level of 61.
  expect(doubts({ ...good, gear_score: 7, equipment: kit(0) }, kit(0))).toEqual([open("item_level"), "gear_score: cannot stand beside the item level"]);
  // Nothing ranked is worn any more: the read clears the number, the repair only lists it.
  expect(doubts({ ...good, equipment: [] }, [])).toEqual(["item_level: no ranked item is worn", "gear_score: no ranked item is worn"]);
});
it("keeps the tooltip lines Blizzard gives for each equipped item: type, binding, armor, weapon, stats, Equip lines and set", () => {
  // Three items as Blizzard's Forever API sent them on 2026-11-27 (links trimmed): no item level on any.
  const row = parseCharacter(profile, tooltipEquipment, pvp, "date", "ember-vale");
  const mantle = row.equipment.find((e) => e.name === "Beastmaster's Mantle")!;
  expect(mantle.level).toBeNull();
  expect(mantle.tip).toEqual({
    binding: "Binds when picked up", slot: "Shoulder", kind: "Mail", armor: 286,
    stats: ["+12 Intellect", "+13 Agility", "+18 Stamina"],
    set: {
      name: "Beastmaster Armor",
      pieces: expect.arrayContaining([{ name: "Beastmaster's Treads", equipped: true }, { name: "Beastmaster's Chest", equipped: false }]),
      bonuses: expect.arrayContaining([{ text: "Set: +8 All Resistances.", count: 2, active: true }]),
    },
  });
  expect(mantle.tip!.set!.pieces).toHaveLength(8);
  const blade = row.equipment.find((e) => e.slot === "MAIN_HAND")!;
  expect(blade.tip).toMatchObject({ damage: expect.stringMatching(/^\d+ - \d+ Damage$/), speed: expect.stringMatching(/^Speed \d+\.\d\d$/), dps: expect.stringMatching(/damage per second/) });
  expect(blade.tip!.bonus_stats!.length).toBeGreaterThan(0);
  // A hidden subclass (a ring's "Miscellaneous") is not printed, as the game does not.
  const hidden = parseCharacter(profile, { equipped_items: [{ ...tooltipEquipment.equipped_items[0], is_subclass_hidden: true }] }, pvp, "date", "ember-vale");
  expect(hidden.equipment[0].tip).not.toHaveProperty("kind");
  const treads = row.equipment.find((e) => e.name === "Beastmaster's Treads")!;
  expect(treads.tip!.effects).toEqual(["Equip: Increases damage dealt by your pet by 3%."]);
});
it("an item from the old fixture keeps its six fields and no tip; a malformed tooltip field never fails the character", () => {
  expect(parseCharacter(profile, equipment, pvp, "date", "ember-vale").equipment.every((e) => !("tip" in e))).toBe(true);
  const odd = tooltipEquipment.equipped_items.map((i) => ({ ...i, stats: "broken", set: { items: 3 } }));
  const row = parseCharacter(profile, { equipped_items: odd }, pvp, "date", "ember-vale");
  expect(row.equipment.find((e) => e.name === "Beastmaster's Mantle")!.tip).toEqual({ binding: "Binds when picked up", slot: "Shoulder", kind: "Mail", armor: 286 });
});
