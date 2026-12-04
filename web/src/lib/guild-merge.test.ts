import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { armoryGuild } from "./armory.fixture";
import { createMemoryArmoryStore, type ArmoryStore, type MemoryArmoryStore } from "./armory-store";
import { playerStore } from "./player-store";
import type { GuildSummary } from "@kb/guilds";

const holder = vi.hoisted(() => ({ store: null as ArmoryStore | null, corpusReads: 0 }));
vi.mock("./armory-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("./armory-store")>()), armoryStore: () => holder.store }));
/** The addon's side of the guild search: what loadGuildSearch and loadRealmPage answer. */
const addon = vi.hoisted(() => ({ results: [] as GuildSummary[], unreachable: false, realm: null as GuildSummary[] | null }));
vi.mock("./guilds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./guilds")>()),
  loadGuildSearch: async (prefix: string) => ({ results: addon.results.filter((g) => g.guildName.toLowerCase().startsWith(prefix.split(" ")[0]!)), unreachable: addon.unreachable, partial: false, dataAsOf: null }),
  loadRealmPage: async () => (addon.realm === null ? null : { realm: "CAMWOW US1 Realm 3 PvE", guilds: addon.realm, capped: false, dataAsOf: null }),
}));
vi.mock("./guild-ladder-store", () => ({ loadStoredGuildLadder: async () => null }));
vi.mock("./upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./upload-store")>()),
  uploadStore: { loadCorpus: async () => { holder.corpusReads += 1; return { uploads: 0, records: [], dataAsOf: "2026-11-10T00:00:00.000Z" }; } },
}));

const held = globalThis as typeof globalThis & { __everlootPlayers?: unknown };
let mem: MemoryArmoryStore;
beforeEach(() => {
  held.__everlootPlayers = undefined;
  mem = createMemoryArmoryStore(() => new Date("2026-11-10T00:00:00Z"));
  // Fatal is on US Normal, as the live armory has it; Glizzy Gang is on both EU and US, a different guild in each.
  mem.putGuild(armoryGuild({ region: "us", slug: "fatal", name: "Fatal", rulesetId: 2, ruleset: "Normal" }), []);
  mem.putGuild(armoryGuild({ region: "eu", slug: "glizzy-gang", name: "Glizzy Gang", rulesetId: 2, ruleset: "Normal" }), []);
  mem.putGuild(armoryGuild({ region: "us", slug: "frères-de-sang", name: "Frères de Sang", rulesetId: 2, ruleset: "Normal" }), []);
  holder.store = mem;
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  addon.results = [];
  addon.unreachable = false;
  addon.realm = null;
});
afterEach(() => { vi.unstubAllEnvs(); held.__everlootPlayers = undefined; });

describe("the armory guild an addon guild is", () => {
  test("reads the region from the realm's name and the ruleset from its ending, and slugs the name as the armory does", async () => {
    const { armoryKeyOf } = await import("./guild-merge");
    expect(armoryKeyOf("CAMWOW US1 Realm 3 PvE", "Fatal")).toEqual({ region: "us", slug: "fatal", rulesetId: 2 });
    expect(armoryKeyOf("CAMWOW US1 Realm 4 PvP", "Je me Souviens")).toEqual({ region: "us", slug: "je-me-souviens", rulesetId: 1 });
    expect(armoryKeyOf("CAMWOW EU2 Realm 9 RPPVP", "Glizzy Gang")).toEqual({ region: "eu", slug: "glizzy-gang", rulesetId: 15 });
    expect(armoryKeyOf("camwow-eu1-realm-2-rp", "Ash Pact")).toEqual({ region: "eu", slug: "ash-pact", rulesetId: 3 });
    // Accents stay: the armory's slug is the name in lower case, where the addon address drops them.
    expect(armoryKeyOf("CAMWOW US1 Realm 3 PvE", "Frères de Sang")).toEqual({ region: "us", slug: "frères-de-sang", rulesetId: 2 });
    // A realm whose name does not say its ending matches on region and name alone.
    expect(armoryKeyOf("CAMWOW US1 Realm 7", "Fatal")).toEqual({ region: "us", slug: "fatal", rulesetId: null });
  });

  test("is no guild when the realm names no armory region, or the ruleset has no armory id", async () => {
    const { armoryKeyOf } = await import("./guild-merge");
    expect(armoryKeyOf("Olympus", "Fatal")).toBeNull();
    expect(armoryKeyOf("Busy KR1 Realm", "Fatal")).toBeNull();
    expect(armoryKeyOf("CAMWOW US1 Realm 5 Hardcore", "Fatal")).toBeNull();
    expect(armoryKeyOf("CAMWOW US1 Realm 3 PvE", "!!")).toBeNull();
    // A realm whose name says two regions or two rulesets is no armory realm: no guess between them.
    expect(armoryKeyOf("CAMWOW US1 EU2 Realm PvE PvP", "Fatal")).toBeNull();
    expect(armoryKeyOf("CAMWOW US1 EU2 Realm 3 PvE", "Fatal")).toBeNull();
    expect(armoryKeyOf("CAMWOW US1 Realm PvE PvP", "Fatal")).toBeNull();
    expect(armoryKeyOf("CAMWOW US1 Realm 9 RP PvP", "Fatal")).toEqual({ region: "us", slug: "fatal", rulesetId: 15 });
  });

  test("matches a stored armory guild on region, slug and ruleset", async () => {
    const { armoryGuildOf } = await import("./guild-merge");
    expect(await armoryGuildOf("CAMWOW US1 Realm 3 PvE", "Fatal")).toMatchObject({ region: "us", slug: "fatal" });
    expect(await armoryGuildOf("CAMWOW US1 Realm 3 PvE", "Frères de Sang")).toMatchObject({ region: "us", slug: "frères-de-sang" });
    // Same name, other region: the EU Glizzy Gang is not the US one.
    expect(await armoryGuildOf("CAMWOW US1 Realm 3 PvE", "Glizzy Gang")).toBeNull();
    // Same region and name, other ruleset: not the same guild.
    expect(await armoryGuildOf("CAMWOW US1 Realm 4 PvP", "Fatal")).toBeNull();
    expect(await armoryGuildOf("CAMWOW US1 Realm 7", "Fatal")).toMatchObject({ slug: "fatal" });
  });

  test("is no guild with the armory off, when the guild is hidden, or when the armory cannot be read", async () => {
    const { armoryGuildOf } = await import("./guild-merge");
    vi.stubEnv("EVERLOOT_ARMORY", "");
    expect(await armoryGuildOf("CAMWOW US1 Realm 3 PvE", "Fatal")).toBeNull();
    vi.stubEnv("EVERLOOT_ARMORY", "1");
    await playerStore().suppressGuild("CAMWOW US1 Realm 3 PvE", "Fatal");
    expect(await armoryGuildOf("CAMWOW US1 Realm 3 PvE", "Fatal")).toBeNull();
    holder.store = { ...mem, guild: async () => { throw new Error("down"); } } as ArmoryStore;
    expect(await armoryGuildOf("CAMWOW US1 Realm 3 PvE", "Frères de Sang")).toBeNull();
  });

  test("the addon's side of an armory guild reads the guild data once for the search and the page", async () => {
    vi.stubEnv("EVERLOOT_GUILDS", "1");
    vi.stubEnv("EVERLOOT_PLAYER_PAGES", "1");
    await playerStore().upsert([{ name: "Korgash", realm: "CAMWOW US1 Realm 3 PvE", race: "Orc", class: "WARRIOR", level: 60, guild: "Fatal", seen: "2026-11-09" }]);
    // The search is the addon mock above; the guild data and the page are the real loaders.
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Fatal")];
    const hidden = vi.spyOn(playerStore(), "hiddenGuilds");
    holder.corpusReads = 0;
    const { addonGuildOf } = await import("./guild-merge");
    const found = await addonGuildOf(armoryGuild({ region: "us", slug: "fatal", name: "Fatal", rulesetId: 2, ruleset: "Normal" }));
    expect(found?.members.map((m) => m.name)).toEqual(["Korgash"]);
    expect(holder.corpusReads).toBe(1);
    expect(hidden).toHaveBeenCalledOnce();
  });

  test("an addon guild row is the armory guild when its key matches", async () => {
    const { sameGuild } = await import("./guild-merge");
    const fatal = armoryGuild({ region: "us", slug: "fatal", name: "Fatal", rulesetId: 2 });
    expect(sameGuild({ realm: "CAMWOW US1 Realm 3 PvE", guildName: "Fatal" }, fatal)).toBe(true);
    expect(sameGuild({ realm: "CAMWOW US1 Realm 3 PvE", guildName: "fatal " }, fatal)).toBe(true);
    expect(sameGuild({ realm: "CAMWOW EU1 Realm 3 PvE", guildName: "Fatal" }, fatal)).toBe(false);
    expect(sameGuild({ realm: "CAMWOW US1 Realm 4 PvP", guildName: "Fatal" }, fatal)).toBe(false);
    expect(sameGuild({ realm: "CAMWOW US1 Realm 3 PvE", guildName: "Fatalis" }, fatal)).toBe(false);
  });
});

const summary = (realm: string, guildName: string, over: Partial<GuildSummary> = {}): GuildSummary => ({
  key: `${realm.toLowerCase()}\u0000${guildName.toLowerCase()}`, guildName, realm, faction: "horde", membersSeen: 3, membersPublished: null, kills: 2,
  latestKillAt: null, lastSeen: "2026-11-20", sources: ["seen"], ...over,
});

describe("the one guild search", () => {
  beforeEach(() => { vi.stubEnv("EVERLOOT_GUILDS", "1"); });

  test("one list: a guild both know is one row linking to the armory page; one only the addon knows links to its own", async () => {
    const { findGuilds, foundGuildPath } = await import("./guild-merge");
    mem.putGuild(armoryGuild({ region: "us", slug: "fallen", name: "Fallen", rulesetId: 2, ruleset: "Normal" }), []);
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Fatal"), summary("CAMWOW US1 Realm 3 PvE", "Faded Oath")];
    const found = await findGuilds("fa", null);
    expect(found.armorySearched).toBe(true);
    expect(found.rows.map((r) => [r.name, foundGuildPath(r)])).toEqual([
      ["Faded Oath", "/guilds/camwow-us1-realm-3-pve/faded-oath"],
      ["Fallen", "/armory/us/guilds/fallen"],
      ["Fatal", "/armory/us/guilds/fatal"],
    ]);
    expect(found.rows.find((r) => r.name === "Fatal")?.addon).toHaveLength(1);
  });

  test("matches the whole prefix, not the first word", async () => {
    const { findGuilds } = await import("./guild-merge");
    mem.putGuild(armoryGuild({ region: "us", slug: "je-me-souviens", name: "Je me Souviens", rulesetId: 2, ruleset: "Normal" }), []);
    mem.putGuild(armoryGuild({ region: "us", slug: "je-suis", name: "Je Suis", rulesetId: 2, ruleset: "Normal" }), []);
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Je Vois")];
    expect((await findGuilds("je me", null)).rows.map((r) => r.name)).toEqual(["Je me Souviens"]);
  });

  test("a realm narrows the addon's guilds to that realm and Blizzard's to its region and ruleset", async () => {
    const { findGuilds } = await import("./guild-merge");
    mem.putGuild(armoryGuild({ region: "eu", slug: "fatal-eu", name: "Fatal Eu", rulesetId: 2, ruleset: "Normal" }), []);
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Fatal"), summary("CAMWOW US1 Realm 4 PvP", "Fatalis")];
    const rows = (await findGuilds("fat", "CAMWOW US1 Realm 3 PvE")).rows;
    expect(rows.map((r) => r.name)).toEqual(["Fatal"]);
  });

  test("a realm without a name lists the guilds the addon saw there, and does not claim they are unread", async () => {
    const { findGuilds } = await import("./guild-merge");
    addon.realm = [summary("CAMWOW US1 Realm 3 PvE", "Night Watch")];
    const found = await findGuilds(null, "CAMWOW US1 Realm 3 PvE");
    expect(found.armorySearched).toBe(false);
    expect(found.rows.map((r) => r.name)).toEqual(["Night Watch"]);
  });

  test("hidden and disbanded armory guilds are left out; a source that cannot be read marks the list partial", async () => {
    const { findGuilds } = await import("./guild-merge");
    mem.putGuild(armoryGuild({ region: "us", slug: "deleted", name: "DELETED", rulesetId: 2, ruleset: "Normal" }), []);
    await playerStore().suppressGuild("CAMWOW US1 Realm 3 PvE", "Fatal");
    expect((await findGuilds("de", null)).rows).toEqual([]);
    expect((await findGuilds("fat", null)).rows).toEqual([]);
    holder.store = { ...mem, searchGuilds: async () => { throw new Error("down"); } } as ArmoryStore;
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Frost")];
    const found = await findGuilds("fr", null);
    expect(found.partial).toBe(true);
    expect(found.rows.map((r) => r.name)).toEqual(["Frost"]);
  });

  test("nothing to search reads nothing", async () => {
    const { findGuilds } = await import("./guild-merge");
    holder.store = null;
    expect(await findGuilds(null, null)).toEqual({ rows: [], total: 0, page: 1, armorySearched: false, partial: false });
  });
});

describe("hides apply to the one identity", () => {
  beforeEach(() => {
    vi.stubEnv("EVERLOOT_GUILDS", "1");
    mem.putGuild(armoryGuild({ region: "us", slug: "ember-watch", name: "Ember-Watch", rulesetId: 2, ruleset: "Normal" }), []);
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Ember Watch")];
  });

  test("the two spellings join as one row", async () => {
    const { findGuilds, foundGuildPath } = await import("./guild-merge");
    const rows = (await findGuilds("ember", null)).rows;
    expect(rows.map((r) => [r.name, foundGuildPath(r), r.addon.length])).toEqual([["Ember-Watch", "/armory/us/guilds/ember-watch", 1]]);
  });

  test("hiding the addon's spelling hides Blizzard's row and page", async () => {
    const { findGuilds, resolveAddonGuild } = await import("./guild-merge");
    const { armoryGuildHidden } = await import("./armory-guilds");
    await playerStore().suppressGuild("CAMWOW US1 Realm 3 PvE", "Ember Watch");
    expect((await findGuilds("ember", null)).rows).toEqual([]);
    expect(armoryGuildHidden(await playerStore().hiddenGuilds(), "us", "Ember-Watch", "ember-watch")).toBe(true);
    expect(await resolveAddonGuild("CAMWOW US1 Realm 3 PvE", "Ember Watch")).toEqual({ hidden: true, armory: null });
  });

  test("hiding Blizzard's spelling hides the addon's row and page, on any realm that resolves to it", async () => {
    const { findGuilds, resolveAddonGuild } = await import("./guild-merge");
    await playerStore().suppressGuild("CAMWOW US1 Realm 3 PvE", "Ember-Watch");
    expect((await findGuilds("ember", null)).rows).toEqual([]);
    expect((await resolveAddonGuild("CAMWOW US1 Realm 3 PvE", "Ember Watch")).hidden).toBe(true);
    expect((await resolveAddonGuild("CAMWOW US1 Realm 5 PvE", "Ember Watch")).hidden).toBe(true);
    // Another region's guild of that name is another guild.
    expect((await resolveAddonGuild("CAMWOW EU1 Realm 5 PvE", "Ember Watch")).hidden).toBe(false);
  });

  test("an unreadable hide list lists nothing", async () => {
    const { findGuilds } = await import("./guild-merge");
    vi.spyOn(playerStore(), "hiddenGuilds").mockRejectedValue(new Error("down"));
    expect(await findGuilds("ember", null)).toMatchObject({ rows: [], partial: true });
  });
});

describe("every search the rule takes finds its guilds", () => {
  beforeEach(() => { vi.stubEnv("EVERLOOT_GUILDS", "1"); });

  test("a one-letter first word: A Team", async () => {
    const { findGuilds } = await import("./guild-merge");
    mem.putGuild(armoryGuild({ region: "us", slug: "a-team", name: "A Team", rulesetId: 2, ruleset: "Normal" }), []);
    expect((await findGuilds("a team", null)).rows.map((r) => r.name)).toEqual(["A Team"]);
    expect((await findGuilds("a team", "CAMWOW US1 Realm 3 PvE")).rows.map((r) => r.name)).toEqual(["A Team"]);
  });

  test("the whole prefix before the limit: The Zebras behind more than a hundred The A... guilds", async () => {
    const { findGuilds } = await import("./guild-merge");
    for (let i = 0; i < 120; i++) mem.putGuild(armoryGuild({ region: "us", slug: `the-a${i}`, name: `The A${String.fromCharCode(97 + (i % 26))}${i}`, rulesetId: 2, ruleset: "Normal" }), []);
    mem.putGuild(armoryGuild({ region: "us", slug: "the-zebras", name: "The Zebras", rulesetId: 2, ruleset: "Normal" }), []);
    expect((await findGuilds("the zebras", null)).rows.map((r) => r.name)).toEqual(["The Zebras"]);
    expect((await findGuilds("the zebras", "CAMWOW US1 Realm 3 PvE")).rows.map((r) => r.name)).toEqual(["The Zebras"]);
  });

  test("a realm reads that realm's addon guilds, not the first 25 of every realm", async () => {
    const { findGuilds } = await import("./guild-merge");
    addon.results = Array.from({ length: 25 }, (_, i) => summary("CAMWOW US1 Realm 4 PvP", `Fable ${i}`));
    addon.realm = [summary("CAMWOW US1 Realm 3 PvE", "Fable Keepers")];
    expect((await findGuilds("fable", "CAMWOW US1 Realm 3 PvE")).rows.map((r) => r.name)).toEqual(["Fable Keepers"]);
  });

  test("a realm's list is paged: the 51st guild is on page 2", async () => {
    const { findGuilds, GUILD_FIND_PAGE } = await import("./guild-merge");
    addon.realm = Array.from({ length: 51 }, (_, i) => summary("CAMWOW US1 Realm 3 PvE", `Guild ${String(i).padStart(2, "0")}`));
    const first = await findGuilds(null, "CAMWOW US1 Realm 3 PvE");
    expect(first).toMatchObject({ total: 51, page: 1 });
    expect(first.rows).toHaveLength(GUILD_FIND_PAGE);
    const second = await findGuilds(null, "CAMWOW US1 Realm 3 PvE", 2);
    expect(second.rows.map((r) => r.name)).toEqual(["Guild 50"]);
    expect((await findGuilds(null, "CAMWOW US1 Realm 3 PvE", 9)).page).toBe(2);
  });

  test("an addon-only accented guild links to its own lossless page", async () => {
    const { findGuilds, foundGuildPath } = await import("./guild-merge");
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Élan")];
    expect((await findGuilds("él", null)).rows.map(foundGuildPath)).toEqual(["/guilds/camwow-us1-realm-3-pve/%C3%A9lan"]);
  });
});

describe("an ambiguous match attaches nothing and redirects nothing", () => {
  beforeEach(() => {
    vi.stubEnv("EVERLOOT_GUILDS", "1");
    mem.putGuild(armoryGuild({ region: "us", slug: "ember", name: "Ember", rulesetId: 2, ruleset: "Normal" }), []);
  });

  test("one realm's Ember joins Blizzard's Ember, and the addon page resolves to it", async () => {
    const { findGuilds, resolveAddonGuild } = await import("./guild-merge");
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Ember")];
    expect((await findGuilds("ember", null)).rows.map((r) => [r.name, r.armory?.slug ?? null, r.addon.length])).toEqual([["Ember", "ember", 1]]);
    expect((await resolveAddonGuild("CAMWOW US1 Realm 3 PvE", "Ember")).armory).toMatchObject({ slug: "ember" });
  });

  test("two US PvE realms' Embers: Blizzard's row carries no addon data, each addon guild keeps its own row and page", async () => {
    const { addonGuildOf, findGuilds, resolveAddonGuild } = await import("./guild-merge");
    addon.results = [summary("CAMWOW US1 Realm 3 PvE", "Ember"), summary("CAMWOW US1 Realm 5 PvE", "Ember")];
    const rows = (await findGuilds("ember", null)).rows;
    expect(rows.map((r) => [r.armory?.slug ?? null, r.addon.map((a) => a.realm)])).toEqual([
      [null, ["CAMWOW US1 Realm 3 PvE"]],
      [null, ["CAMWOW US1 Realm 5 PvE"]],
      ["ember", []],
    ]);
    expect(await resolveAddonGuild("CAMWOW US1 Realm 3 PvE", "Ember")).toEqual({ hidden: false, armory: null });
    expect(await addonGuildOf(armoryGuild({ region: "us", slug: "ember", name: "Ember", rulesetId: 2 }))).toBeNull();
  });
});
