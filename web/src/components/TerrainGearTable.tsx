import Link from "@/components/Link";
import EntityLink from "@/components/EntityLink";
import { GAME_NAME_TITLE } from "@/components/EntityRelations";
import { Badge, DataTable, type Column } from "@/components/ui";
import { phoneFacts } from "@/components/ui/phone-facts";
import { instanceHref } from "@/lib/instances";
import { lookHasCard, type ItemLook } from "@/lib/item-look";
import { NO_AREA, speedLabel, TERRAIN_PATH, triggerLabel, type TerrainGear } from "@/lib/terrain";
import { zoneByMapId, zoneHref } from "@/lib/zones";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

export interface GearNames {
  /** The item's name, quality and icon as its own page and hover card show them (lib/item-look.ts). */
  item: (id: number) => ItemLook;
  /** A spell name from the game files, shown with the unconfirmed marker. */
  spell: (id: number) => string | undefined;
  /** An item set name from the game files, shown with the unconfirmed marker. */
  set: (id: number) => string | undefined;
  /** The instances that have a page, by map id, with their names. */
  instances: ReadonlyMap<number, string | null>;
}

/** Where an effect works: its terrain type, the zones and instances of its zone list, or anywhere. */
function Where({ gear, names, zone }: { gear: TerrainGear; names: GearNames; zone?: number }) {
  if (gear.terrain) {
    const parts = zone !== undefined && !gear.terrain.zones.includes(zone) ? gear.terrain.parts.get(zone) : undefined;
    return <><Link prefetch={false} href={`${TERRAIN_PATH}#${gear.terrain.slug}`} className={link}>{gear.terrain.name}</Link>{parts ? <span className="text-fg-2">{` · here: ${parts.join(", ")}`}</span> : null}</>;
  }
  if (gear.places) {
    const places = [
      ...gear.places.zones.flatMap((id) => { const z = zoneByMapId(id); return z ? [{ key: `z${id}`, href: zoneHref(id, z.name), name: z.name }] : []; }),
      ...gear.places.instances.flatMap((id) => (names.instances.has(id) ? [{ key: `i${id}`, href: instanceHref(id, names.instances.get(id) ?? null), name: names.instances.get(id) ?? `Instance ${id}` }] : [])),
    ];
    return places.length ? <>{places.map((p, i) => <span key={p.key}>{i > 0 && ", "}<Link prefetch={false} href={p.href} className={link}>{p.name}</Link></span>)}</> : <span className="text-fg-2">Unreleased places</span>;
  }
  return <span className="text-fg-2">{NO_AREA}</span>;
}

/**
 * Items whose effect needs a kind of ground or changes speed, from the game files: the item, its effect (the spell, by
 * its game-file name, and the speed it gives), how it fires and where it works. Names follow the site's name rules;
 * a row with no name keeps "Item N" / "Spell N".
 */
function Item({ id, names }: { id: number; names: GearNames }) {
  const x = names.item(id);
  return <EntityLink prefetch={false} kind="item" id={id} name={x.name?.name} icon={x.icon} quality={x.quality} unconfirmed={x.name?.source === "files"} noCard={!lookHasCard(x)} />;
}

export default function TerrainGearTable({ gear, names, caption, zone, empty }: { gear: readonly TerrainGear[]; names: GearNames; caption: string; zone?: number; empty?: string }) {
  const columns: Column<TerrainGear>[] = [
    { key: "item", header: "Item", cell: (g) => {
      if (!g.set) return <Item id={g.itemId} names={names} />;
      // A set bonus: the set's name, then each piece, as the item pages list a set.
      const name = names.set(g.set.setId);
      return (
        <span className="inline-flex flex-col gap-1">
          <span className="inline-flex items-center gap-x-2" title={name ? GAME_NAME_TITLE.files : undefined}>{name ?? `Item set ${g.set.setId}`}{name ? <Badge tone="files" /> : null}</span>
          <span className="inline-flex flex-wrap gap-x-3 gap-y-1">{g.set.pieces.map((id) => <Item key={id} id={id} names={names} />)}</span>
        </span>
      );
    } },
    { key: "effect", header: "Effect", cell: (g) => {
      const spell = names.spell(g.spellId);
      const speed = speedLabel(g.speed);
      return (
        <span className="inline-flex flex-wrap items-center gap-x-2">
          <Link prefetch={false} href={`/database/spells/${g.spellId}`} title={spell ? GAME_NAME_TITLE.files : undefined} className={link}>{spell ?? `Spell ${g.spellId}`}</Link>
          {spell ? <Badge tone="files" /> : null}
          {speed ? <span className="font-mono text-meta tabular-nums text-fg-2">{speed}</span> : null}
        </span>
      );
    } },
    { key: "how", header: "How", cell: (g) => triggerLabel(g) },
    { key: "where", header: "Works in", cell: (g) => <Where gear={g} names={names} zone={zone} /> },
  ];
  const named = (id: number) => names.item(id).name?.source === "files";
  const fromFiles = (g: TerrainGear) => Boolean(names.spell(g.spellId)) || (g.set ? Boolean(names.set(g.set.setId)) || g.set.pieces.some(named) : named(g.itemId));
  return <DataTable dense fromFiles={fromFiles} caption={caption} columns={columns} rows={[...gear]} rowKey={(g) => (g.set ? `set-${g.set.setId}-${g.spellId}` : `${g.itemId}-${g.spellId}`)} meta={phoneFacts(columns)} empty={empty} />;
}
