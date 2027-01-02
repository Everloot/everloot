import { unstable_cache } from "next/cache";
import { z } from "zod";
import { authQuery } from "./supabase/server";

// The stored rows also carry the first kill and the kill count, which the dungeons and raids section shows.
const Kill = z.object({
  encounterId: z.number().int().positive(), instanceMapId: z.number().int().positive(), lastKillAt: z.string().datetime({ offset: true }),
  firstKillAt: z.string().datetime({ offset: true }).optional(), killCount: z.number().int().positive().optional(),
});
const History = z.object({ region: z.string(), slug: z.string(), kills: z.array(Kill) });
const GuildHistory = History.extend({ guild_slug: z.string(), guild_name: z.string() });
const InstanceHistory = History.extend({ name: z.string(), surname: z.string() });
export type PublicHistory = z.infer<typeof History>;
export type PublicGuildHistory = z.infer<typeof GuildHistory>;
export type PublicInstanceHistory = z.infer<typeof InstanceHistory>;
type CharacterIdentity = { region: string; slug: string } | { ruleset: string; realm: string; name: string };
export interface ProgressionStore {
  characters(characters: readonly CharacterIdentity[]): Promise<PublicHistory[]>;
  /**
   * Public histories by guild. The site's store keeps them five minutes; `revision` (the hide counter) becomes part of
   * that copy's key, and null, a counter that could not be read, reads them afresh.
   */
  region(region: string | null, revision?: string | null): Promise<PublicGuildHistory[]>;
  /** Up to 500 public histories with a kill in one instance, newest kill first, holding only that instance's kills. */
  instance(mapId: number): Promise<PublicInstanceHistory[]>;
}
type Query = <T>(path: string, init?: RequestInit) => Promise<T>;

export function createCloudProgressionStore(query: Query = authQuery): ProgressionStore {
  async function rpc<T>(name: string, body: unknown, schema: z.ZodType<T>) {
    return schema.parse(await query(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) }));
  }
  return {
    characters: (characters) => rpc("public_boss_kills", { p_characters: characters }, z.array(History)),
    region: (region) => rpc("public_boss_kill_characters", { p_region: region }, z.array(GuildHistory)),
    instance: (mapId) => rpc("public_instance_clears", { p_map: mapId }, z.array(InstanceHistory)),
  };
}

export function createUnavailableProgressionStore(): ProgressionStore {
  const fail = async (): Promise<never> => { throw new Error("Progression storage is unavailable"); };
  return { characters: fail, region: fail, instance: fail };
}

// Five minutes, like the armory boards. Character and guild hides invalidate these same tags.
const cachedCharacters = unstable_cache(async (characters: CharacterIdentity[]) =>
  createCloudProgressionStore().characters(characters), ["public-boss-kills"], { revalidate: 300, tags: ["players", "guilds"] });
// The revision is an argument only so it is part of the key: a list saved under one counter is never read under another.
const cachedRegion = unstable_cache(async (region: string | null, ..._revision: string[]) =>
  createCloudProgressionStore().region(region), ["public-boss-kill-region"], { revalidate: 300, tags: ["players", "guilds"] });
const cachedInstance = unstable_cache(async (mapId: number) =>
  createCloudProgressionStore().instance(mapId), ["public-instance-clears"], { revalidate: 300, tags: ["players", "guilds"] });

export async function progressionByLink(identity: { ruleset: string; realm: string; name: string }) {
  try {
    const rows = await progressionStore().characters([identity]);
    return rows.length === 1 ? rows[0]! : null;
  } catch { return null; }
}

export function progressionStore(env: Record<string, string | undefined> = process.env): ProgressionStore {
  if (!env.SUPABASE_URL?.trim() || !env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return createUnavailableProgressionStore();
  return { characters: (characters) => cachedCharacters([...characters]), region: (region, revision) =>
    revision === null ? createCloudProgressionStore().region(region) : cachedRegion(region, ...(revision === undefined ? [] : [revision])), instance: cachedInstance };
}
