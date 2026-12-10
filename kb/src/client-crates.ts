/**
 * The client crates: the material bundles that fill each Waylaid Crate (items whose `ItemSparse.Display_lang` starts
 * with "Waylaid Crate"). The crate's use spell (`ItemXItemEffect` -> `ItemEffect.SpellID`) lists one bundle per line
 * of its text (`Spell.Description_lang`, "- $M3 Liferoot"); `$M<n>` is the value of the spell's effect n-1
 * (`SpellEffect.EffectBasePointsF`), the quantity, and the material is the one item whose name is that line's name.
 * A crate is left out, with the reason, when it has no such list or a line names no item or several, so a bundle is
 * never guessed. Ids and numbers only: the names that tie a line to its item stay in private storage
 * (docs/DATA_POLICY.md), and the delivery-cost page names items under the item name rule. Blizzard's data, labelled
 * "found in game files, unconfirmed". The build watch regenerates it with every new build.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { GAME_DATA_CREDIT } from "@everloot/protocol";
import { readClientMeta, readClientRows, readClientTables } from "./client-snapshot.js";
import { CLIENT_LABEL } from "./edges.js";

export const CRATES_SCHEMA = "everloot.client-crates/1";
/** The name the crates the delivery calculator lists start with. */
export const CRATE_NAME_PREFIX = "Waylaid Crate";

const ClientCrate = z.object({
  /** The use spell whose text lists the bundles. */
  spell: z.number().int().positive(),
  /** One `[material item id, quantity]` per bundle, in the spell text's order. Any one bundle fills the crate. */
  bundles: z.array(z.tuple([z.number().int().positive(), z.number().int().positive()])).min(1),
});

export const ClientCrates = z.object({
  schema: z.literal(CRATES_SCHEMA),
  label: z.literal(CLIENT_LABEL),
  credit: z.string(),
  build: z.object({
    product: z.string(), buildId: z.number().int(), version: z.string(), buildConfig: z.string(),
    definitions: z.string().nullable(), extractedAt: z.string(),
  }),
  /** Every crate with its bundles, keyed by the crate's item id, in id order in the file. */
  crates: z.record(z.string(), ClientCrate),
  /** The crates left out, keyed by item id, with why. */
  skipped: z.record(z.string(), z.string()),
  note: z.literal("ids and quantities are the game files'; names, prices and rewards are not in this file"),
});
export type ClientCrates = z.infer<typeof ClientCrates>;
export type ClientCrate = z.infer<typeof ClientCrate>;

/** One crate per line, so a new build's file reads as a line diff in review. */
export function serializeClientCrates(table: ClientCrates): string {
  const { crates, ...head } = table;
  const top = JSON.stringify(head, null, 1).replace(/\n}$/, "");
  const ids = Object.keys(crates).sort((a, b) => Number(a) - Number(b));
  const rows = ids.map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(crates[id])}`);
  return `${top},\n "crates": {\n${rows.join(",\n")}\n }\n}\n`;
}

const BUNDLE_LINE = /^-\s*\$M(\d+)\s+(.+?)\s*(?:\|r)?\s*$/;
const nameOf = (row: Record<string, unknown> | undefined) => (typeof row?.Display_lang === "string" ? row.Display_lang.trim() : "");

export function buildClientCrates(snapshotPath: string): ClientCrates {
  const meta = readClientMeta(snapshotPath);
  const present = new Set(readClientTables(snapshotPath));
  const get = (t: string) => (present.has(t) ? readClientRows(snapshotPath, t) : new Map<number, Record<string, unknown>>());
  const sparse = get("ItemSparse");
  const itemEffects = get("ItemEffect");
  const spells = get("Spell");
  const byName = new Map<string, number[]>();
  for (const [id, row] of sparse) {
    const name = nameOf(row);
    if (name) byName.set(name, [...(byName.get(name) ?? []), id]);
  }
  const spellsOf = new Map<number, number[]>();
  for (const row of get("ItemXItemEffect").values()) {
    const spell = Number(itemEffects.get(Number(row.ItemEffectID))?.SpellID ?? 0);
    if (spell > 0) spellsOf.set(Number(row.ItemID), [...(spellsOf.get(Number(row.ItemID)) ?? []), spell]);
  }
  const quantity = new Map<string, unknown>();
  for (const row of get("SpellEffect").values()) {
    if (Number(row.DifficultyID ?? 0) === 0) quantity.set(`${Number(row.SpellID)}:${Number(row.EffectIndex)}`, row.EffectBasePointsF);
  }

  const crates: Record<string, ClientCrate> = {};
  const skipped: Record<string, string> = {};
  for (const [id, row] of [...sparse].sort(([a], [b]) => a - b)) {
    if (!nameOf(row).startsWith(CRATE_NAME_PREFIX)) continue;
    const lists = (spellsOf.get(id) ?? []).map((spell) => {
      const text = spells.get(spell)?.Description_lang;
      const lines = typeof text === "string" ? text.split(/\r?\n/).map((l) => BUNDLE_LINE.exec(l.trim())).filter((m) => m !== null) : [];
      return { spell, lines };
    }).filter((l) => l.lines.length > 0);
    if (lists.length !== 1) { skipped[id] = lists.length ? "more than one material list" : "no material list"; continue; }
    const [{ spell, lines }] = lists;
    let reason: string | null = null;
    const bundles: [number, number][] = [];
    for (const [, effect, name] of lines) {
      const items = byName.get(name) ?? [];
      const count = quantity.get(`${spell}:${Number(effect) - 1}`);
      if (items.length !== 1) reason = items.length ? `a material name matches ${items.length} items` : "a material name matches no item";
      else if (typeof count !== "number" || !Number.isInteger(count) || count <= 0) reason = "a quantity is not a whole number";
      else bundles.push([items[0], count]);
      if (reason) break;
    }
    if (reason) skipped[id] = reason;
    else crates[id] = ClientCrate.parse({ spell, bundles });
  }
  return ClientCrates.parse({
    schema: CRATES_SCHEMA, label: CLIENT_LABEL, credit: GAME_DATA_CREDIT,
    build: { product: meta.product, buildId: meta.buildId, version: meta.version, buildConfig: meta.buildConfig, definitions: meta.definitions, extractedAt: meta.extractedAt },
    skipped,
    crates,
    note: "ids and quantities are the game files'; names, prices and rewards are not in this file",
  });
}

/** Writes the table to `path` (the site's copy is web/src/data/game-data/client-crates.json). */
export function writeClientCrates(snapshotPath: string, path: string): ClientCrates {
  const table = buildClientCrates(snapshotPath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serializeClientCrates(table));
  return table;
}
