import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validGuildName } from "@everloot/protocol";
import { luaString } from "./bridge/lua";

const ADDON = "EverlootGuildDirectory";
const MAX_BYTES = 2_000_000;
const MAX_AGE = 1800;
type Guild = {
  name: string;
  faction: "alliance" | "horde" | null;
  membersSeen: number | null;
  membersPublished: number | null;
  gear: { average: number; measured: number; roster: number } | null;
  dungeons: { cleared: number; total: number } | null;
  roster: { label: string; count: number }[];
  instances: { name: string; kind: "dungeon" | "raid"; killed: number; total: number }[];
};
type Directory = { schema: 1; asOf: string | null; capped: boolean; expiresAt: number; guilds: Guild[] };

const count = (n: unknown, max = 100_000): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
const nullableCount = (n: unknown) => n === null || count(n);
const realmKey = (realm: string) => realm.toLowerCase().replace(/’/g, "'").replace(/[\s-]+/g, " ").trim();

function parseDirectory(raw: unknown, now: number): Directory {
  const data = raw as Partial<Directory> | null;
  if (!data || data.schema !== 1 || typeof data.capped !== "boolean" ||
    (data.asOf !== null && (typeof data.asOf !== "string" || data.asOf.length > 32 || !Number.isFinite(Date.parse(data.asOf)))) ||
    !count(data.expiresAt, now + MAX_AGE + 300) || data.expiresAt <= now ||
    !Array.isArray(data.guilds) || data.guilds.length > 200) throw new Error("Invalid guild directory");
  for (const g of data.guilds) {
    if (!g || !validGuildName(g.name) || (g.faction !== null && g.faction !== "alliance" && g.faction !== "horde") ||
      !nullableCount(g.membersSeen) || !nullableCount(g.membersPublished) ||
      (g.gear !== null && (!g.gear || !Number.isFinite(g.gear.average) || g.gear.average <= 0 || g.gear.average > 10_000 ||
        !count(g.gear.roster) || !count(g.gear.measured, g.gear.roster) || g.gear.measured === 0)) ||
      (g.dungeons !== null && (!g.dungeons || !count(g.dungeons.total, 100) || g.dungeons.total === 0 ||
        !count(g.dungeons.cleared, g.dungeons.total))) ||
      !Array.isArray(g.roster) || g.roster.length > 18 ||
      !Array.isArray(g.instances) || g.instances.length > 40) throw new Error("Invalid guild summary");
    for (const entry of g.roster) {
      if (!entry || typeof entry.label !== "string" || entry.label.length < 1 || entry.label.length > 30 ||
        !count(entry.count) || entry.count === 0) throw new Error("Invalid guild roster count");
    }
    for (const i of g.instances) {
      if (!i || typeof i.name !== "string" || i.name.length < 1 || i.name.length > 120 ||
        (i.kind !== "dungeon" && i.kind !== "raid") || !count(i.total, 100) || !count(i.killed, i.total) ||
        i.killed === 0) throw new Error("Invalid guild instance summary");
    }
  }
  return data as Directory;
}

function render(g: Guild) {
  const gear = g.gear ? `{average=${g.gear.average},measured=${g.gear.measured},roster=${g.gear.roster}}` : "nil";
  const dungeons = g.dungeons ? `{cleared=${g.dungeons.cleared},total=${g.dungeons.total}}` : "nil";
  const roster = g.roster.map((entry) => `{label=${luaString(entry.label)},count=${entry.count}}`).join(",");
  const instances = g.instances.map((i) =>
    `{name=${luaString(i.name)},kind=${luaString(i.kind)},killed=${i.killed},total=${i.total}}`).join(",");
  return `{name=${luaString(g.name)},faction=${g.faction ? luaString(g.faction) : "nil"},` +
    `membersSeen=${g.membersSeen ?? "nil"},membersPublished=${g.membersPublished ?? "nil"},gear=${gear},dungeons=${dungeons},roster={${roster}},instances={${instances}}}`;
}

export async function refreshGuildDirectory(options: {
  realms: string[]; endpoint: string; addonsDir: string; current: () => boolean; fetch?: typeof fetch; now?: () => number;
}) {
  const rows: string[] = [];
  for (const realm of new Set(options.realms.map(realmKey))) {
    if (!options.current()) return;
    const url = new URL("/api/progression/guilds", options.endpoint);
    url.searchParams.set("realm", realm);
    const response = await (options.fetch ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`Guild directory: HTTP ${response.status}`);
    const body = await response.text();
    if (Buffer.byteLength(body) > MAX_BYTES) throw new Error("Guild directory exceeds size limit");
    const data = parseDirectory(JSON.parse(body), Math.floor((options.now ?? Date.now)() / 1000));
    const asOf = data.asOf === null ? "nil" : luaString(data.asOf);
    rows.push(`[${luaString(realm)}]={expiresAt=${data.expiresAt},asOf=${asOf},capped=${data.capped},guilds={\n${data.guilds.map(render).join(",\n")}\n}}`);
  }
  if (!options.current()) return;
  const dir = join(options.addonsDir, ADDON);
  mkdirSync(dir, { recursive: true });
  for (const [file, body] of [
    [`${ADDON}.lua`, `EverlootGuildDirectoryDB = {schema=1,realms={\n${rows.join(",\n")}\n}}\n`],
    [`${ADDON}.toc`, `## Interface: 16001\n## Title: Everloot Guild Directory\n## Notes: Public guild summaries refreshed by Everloot Desktop.\n${ADDON}.lua\n`],
  ] as const) {
    const path = join(dir, file);
    writeFileSync(`${path}.tmp`, body);
    renameSync(`${path}.tmp`, path);
  }
}
