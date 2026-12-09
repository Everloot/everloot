import { beforeEach, expect, it, vi } from "vitest";
import { guildHideKey } from "@/lib/player-store";

const reads = vi.hoisted(() => ({ guild: vi.fn(), roster: vi.fn(), hiddenGuilds: vi.fn() }));
vi.mock("@/lib/data-guard", () => ({ admit: async () => undefined }));
vi.mock("@/lib/armory-store", () => ({ armoryStore: () => reads }));
vi.mock("@/lib/player-store", async (actual) => ({ ...await actual<typeof import("@/lib/player-store")>(), playerStore: () => reads }));

import { GET } from "./route";

const guild = { region: "us", slug: "ember-watch", name: "Ember Watch", faction: "Horde", ruleset: "PvP", memberCount: 51, fetchedAt: "2026-12-09" };
const request = () => new Request("https://everloot.app/api/players/guild?path=/armory/us/guilds/ember-watch");

beforeEach(() => {
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  vi.resetAllMocks();
  reads.guild.mockResolvedValue(guild);
  reads.hiddenGuilds.mockResolvedValue(new Set());
});

it("does not reveal a hidden guild or fetch its roster", async () => {
  reads.hiddenGuilds.mockResolvedValue(new Set([guildHideKey("CAMWOW US1 Realm 4 PvP", guild.name)]));
  expect((await GET(request())).status).toBe(404);
  expect(reads.roster).not.toHaveBeenCalled();
});

it("only links roster members with a stored Armory profile", async () => {
  const member = { characterSlug: "sample-oak", name: "Sample", surname: "Oak", level: 48, itemLevel: 45 };
  reads.roster.mockResolvedValue([{ ...member, stored: true }, { ...member, characterSlug: "never-read", stored: false }]);
  const response = await GET(request());
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect((await response.json()).guild.members.map((row: { href: string | null }) => row.href)).toEqual([
    "/armory/us/sample-oak", null,
  ]);
});
