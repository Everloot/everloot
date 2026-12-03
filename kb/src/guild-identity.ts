import { guildKey } from "./guilds.js";

/**
 * One identity per guild (docs/design/specs/2026-12-03-guilds-one-home.md).
 *
 * A guild is Blizzard's region + slug when the armory has read it. The addon names a guild by realm + name; that data
 * (members seen, agreed kills, the officers' board) joins the Blizzard guild whose region, slug and ruleset the realm
 * and name give. The realm-to-region/ruleset mapping lives with the site's realm map, so the join takes it as
 * `keyOf`. A guild only the addon knows keeps its realm + name key.
 *
 * Known failure mode: a renamed guild. Blizzard's slug follows the new name, the addon's older rows keep the old one,
 * so the old name stays an addon-only guild until the addon reports the new name.
 */

/** The armory key an addon guild would have; `rulesetId` null when the realm names no ruleset (matches any). */
export interface ArmoryKey { region: string; slug: string; rulesetId: number | null }

export interface ArmoryGuildRef { region: string; slug: string; name: string; rulesetId: number }

export interface AddonGuildRef { realm: string; guildName: string }

export type JoinedGuild<A extends ArmoryGuildRef, D extends AddonGuildRef> =
  /** `id` is "region/slug"; `addon` holds every addon guild that joined it (usually zero or one). */
  | { id: string; name: string; armory: A; addon: D[] }
  /** `id` is the addon's realm + name key; not read from Blizzard yet. */
  | { id: string; name: string; armory: null; addon: [D] };

/** Whether an addon guild's key is this armory guild. */
export function armoryMatch(key: ArmoryKey | null, armory: Pick<ArmoryGuildRef, "region" | "slug" | "rulesetId">): boolean {
  return key !== null && key.region === armory.region && key.slug === armory.slug && (key.rulesetId === null || key.rulesetId === armory.rulesetId);
}

/**
 * One row per guild from both lists, by name then id. Each addon guild joins the armory guild its key matches; the
 * rest stay addon-only. An armory guild never splits: two addon spellings of one guild both join it.
 */
export function joinGuilds<A extends ArmoryGuildRef, D extends AddonGuildRef>(
  armory: readonly A[], addon: readonly D[], keyOf: (realm: string, guildName: string) => ArmoryKey | null,
): JoinedGuild<A, D>[] {
  const byId = new Map<string, { id: string; name: string; armory: A; addon: D[] }>();
  for (const a of armory) {
    const id = `${a.region}/${a.slug}`;
    if (!byId.has(id)) byId.set(id, { id, name: a.name, armory: a, addon: [] });
  }
  const alone = new Map<string, { id: string; name: string; armory: null; addon: [D] }>();
  for (const d of addon) {
    const key = keyOf(d.realm, d.guildName);
    const joined = key ? byId.get(`${key.region}/${key.slug}`) : undefined;
    if (joined && armoryMatch(key, joined.armory)) { joined.addon.push(d); continue; }
    const id = guildKey(d.realm, d.guildName);
    if (!alone.has(id)) alone.set(id, { id, name: d.guildName.trim(), armory: null, addon: [d] });
  }
  return [...byId.values(), ...alone.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.id.localeCompare(b.id));
}

/**
 * The search rule for a guild name: 2 to 24 letters, words split by single spaces, matched from the start of the
 * whole name and case-insensitive. Returns the lower-cased prefix, or null for text the rule refuses.
 */
export function guildNamePrefix(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return text.length >= 2 && text.length <= 24 && /^\p{L}+(?: \p{L}+)*$/u.test(text) ? text : null;
}

/** Whether a guild name starts with a prefix guildNamePrefix gave. */
export const nameStartsWith = (name: string, prefix: string): boolean =>
  name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase().startsWith(prefix);
