import { describe, expect, test } from "vitest";
import { armoryMatch, guildNamePrefix, joinGuilds, nameStartsWith, onlyRealm, type ArmoryKey } from "../src/guild-identity.js";

/** A stand-in for the site's realm map: "US1 ... PvE" is US Normal (2), "US1 ... PvP" is US PvP (1). */
const keyOf = (realm: string, guildName: string): ArmoryKey | null => {
  const region = /\bUS\d/.test(realm) ? "us" : /\bEU\d/.test(realm) ? "eu" : null;
  if (!region) return null;
  const rulesetId = /PvE$/.test(realm) ? 2 : /PvP$/.test(realm) ? 1 : null;
  return { region, slug: guildName.toLowerCase().replace(/\s+/g, "-"), rulesetId };
};

const armory = (region: string, slug: string, name: string, rulesetId = 2) => ({ region, slug, name, rulesetId });
const addon = (realm: string, guildName: string) => ({ realm, guildName });

describe("joinGuilds", () => {
  test("a guild both know is one row keyed by region and slug, holding the addon's data", () => {
    const rows = joinGuilds([armory("us", "fatal", "Fatal")], [addon("CAMWOW US1 Realm 3 PvE", "Fatal")], keyOf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "us/fatal", name: "Fatal", armory: { slug: "fatal" }, addon: [{ guildName: "Fatal" }] });
  });

  test("a guild only the addon knows keeps its realm and name key and no armory row", () => {
    const rows = joinGuilds([], [addon("CAMWOW US1 Realm 3 PvE", "Night Watch")], keyOf);
    expect(rows).toEqual([{ id: "camwow us1 realm 3 pve\u0000night watch", name: "Night Watch", armory: null, addon: [addon("CAMWOW US1 Realm 3 PvE", "Night Watch")] }]);
  });

  test("a guild only the armory knows is one row with no addon data", () => {
    expect(joinGuilds([armory("eu", "danish-vanguard", "Danish Vanguard")], [], keyOf)).toEqual([
      { id: "eu/danish-vanguard", name: "Danish Vanguard", armory: armory("eu", "danish-vanguard", "Danish Vanguard"), addon: [] },
    ]);
  });

  test("the ruleset must agree when the realm names one; a realm without one joins on region and slug", () => {
    const rows = joinGuilds(
      [armory("us", "fatal", "Fatal", 2)],
      [addon("CAMWOW US1 Realm 4 PvP", "Fatal"), addon("CAMWOW US1 Realm 7", "Fatal")],
      keyOf,
    );
    expect(rows.map((r) => [r.id, r.armory ? r.addon.map((a) => a.realm) : "addon-only"])).toEqual([
      ["camwow us1 realm 4 pvp\u0000fatal", "addon-only"],
      ["us/fatal", ["CAMWOW US1 Realm 7"]],
    ]);
  });

  test("the same name in another region is another guild; a realm with no region joins nothing", () => {
    const rows = joinGuilds([armory("eu", "glizzy-gang", "Glizzy Gang")], [addon("CAMWOW US1 Realm 3 PvE", "Glizzy Gang"), addon("Olympus", "Glizzy Gang")], keyOf);
    expect(rows.filter((r) => r.armory === null)).toHaveLength(2);
    expect(rows.find((r) => r.armory)?.addon).toEqual([]);
  });

  test("addon guilds on two realms that match one armory guild are ambiguous: none joins it", () => {
    const rows = joinGuilds([armory("us", "ember", "Ember")], [addon("CAMWOW US1 Realm 3 PvE", "Ember"), addon("CAMWOW US1 Realm 5 PvE", "Ember")], keyOf);
    expect(rows.map((r) => [r.id, r.addon.map((a) => a.realm)])).toEqual([
      ["camwow us1 realm 3 pve\u0000ember", ["CAMWOW US1 Realm 3 PvE"]],
      ["camwow us1 realm 5 pve\u0000ember", ["CAMWOW US1 Realm 5 PvE"]],
      ["us/ember", []],
    ]);
    // Two spellings on one realm are still one guild, and both join.
    const one = joinGuilds([armory("us", "ember-watch", "Ember-Watch")], [addon("CAMWOW US1 Realm 3 PvE", "Ember Watch"), addon("CAMWOW US1 Realm 3 PvE", "Ember-Watch")], keyOf);
    expect(one).toHaveLength(1);
    expect(one[0]!.addon).toHaveLength(2);
  });

  test("onlyRealm names the one realm of the matches, or null for none or two", () => {
    expect(onlyRealm([addon("CAMWOW US1 Realm 3 PvE", "Ember"), addon("camwow us1 realm 3 pve", "Ember")])).toBe("CAMWOW US1 Realm 3 PvE");
    expect(onlyRealm([addon("CAMWOW US1 Realm 3 PvE", "Ember"), addon("CAMWOW US1 Realm 5 PvE", "Ember")])).toBeNull();
    expect(onlyRealm([])).toBeNull();
  });

  test("a renamed guild does not join: the armory has the new name, the addon the old", () => {
    const rows = joinGuilds([armory("us", "new-dawn", "New Dawn")], [addon("CAMWOW US1 Realm 3 PvE", "Old Dawn")], keyOf);
    expect(rows.map((r) => r.armory ? "armory" : "addon")).toEqual(["armory", "addon"]);
  });

  test("rows run by name, case-insensitive", () => {
    const rows = joinGuilds([armory("us", "zeal", "Zeal"), armory("us", "ash", "ash")], [addon("CAMWOW US1 Realm 3 PvE", "Bold")], keyOf);
    expect(rows.map((r) => r.name)).toEqual(["ash", "Bold", "Zeal"]);
  });
});

test("armoryMatch needs region and slug, and the ruleset only when the key names one", () => {
  expect(armoryMatch(null, armory("us", "fatal", "Fatal"))).toBe(false);
  expect(armoryMatch({ region: "us", slug: "fatal", rulesetId: null }, armory("us", "fatal", "Fatal"))).toBe(true);
  expect(armoryMatch({ region: "us", slug: "fatal", rulesetId: 1 }, armory("us", "fatal", "Fatal"))).toBe(false);
});

describe("the guild search rule", () => {
  test("2 to 24 letters, single spaces between words, lower-cased", () => {
    expect(guildNamePrefix("  Je  Me ")).toBe("je me");
    expect(guildNamePrefix("Frères")).toBe("frères");
    expect(guildNamePrefix("ab")).toBe("ab");
    expect(guildNamePrefix("a".repeat(24))).toBe("a".repeat(24));
  });

  test("refuses one letter, more than 24, digits, punctuation and anything not a string", () => {
    for (const bad of ["a", "a".repeat(25), "abc1", "a-b", "<script>", "", undefined, 3]) expect(guildNamePrefix(bad), String(bad)).toBeNull();
  });

  test("matches the whole start of the name, not one word", () => {
    expect(nameStartsWith("Je me Souviens", "je me s")).toBe(true);
    expect(nameStartsWith("Je Suis", "je me")).toBe(false);
    expect(nameStartsWith("Night  Watch", "night w")).toBe(true);
  });
});
