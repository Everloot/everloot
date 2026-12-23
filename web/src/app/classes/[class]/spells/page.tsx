import type { Metadata } from "next";
import ClassNavigation from "../../ClassNavigation";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { CLASS_TEXT } from "@/components/talents/TalentTreeView";
import { Container, PageHeader } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import { classLabel } from "@/lib/class-context";
import { classSpellLevels } from "@/lib/class-hub";
import { loadSiteAssets, loadSpellNames } from "@/lib/game-assets";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { pageMetadata } from "@/lib/seo";
import { classSpellRanks, SPELLS_BUILD } from "@/lib/spell-card";
import { isTalentClass, loadCatalog } from "@/lib/talents/catalogs";
import { ListNote, NameCell } from "../../../database/list-parts";
import { unnamed } from "@/lib/unnamed";

// The spell names are read from private storage on each request, as on the spell pages; the class hub is built once
// per deploy and cannot read them, so the list by level is a page of its own.
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ class: string }> };

const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
// A rune's engraving spell, as the files name it: "Engrave Cloak - Arcane Barrage".
const ENGRAVE = /^Engrave \S+ - (.+)$/;

/**
 * Talents and runes out of the level groups: the files give talents level 1, which is no trainer level (runes and their
 * abilities have no level in build 71139, so none reach here today; a later build that gives one still goes apart). A talent is a
 * spell of the class's talent catalog; a rune is an "Engrave <slot> - <rune>" spell. A level-1 spell named like a
 * talent or a rune (its proc, or the rune's ability) goes with them. Within a group a name (with its rank) shows once.
 */
function splitTalentsAndRunes(levels: { level: number; spells: number[] }[], talentIds: Set<number>, nameOf: (id: number) => string | undefined, ranks: ReadonlyMap<number, number> = new Map()) {
  const all = levels.flatMap((l) => l.spells);
  const runes = new Set(all.flatMap((id) => ENGRAVE.exec(nameOf(id) ?? "")?.[1] ?? []));
  const talents = new Set([...talentIds].flatMap((id) => nameOf(id) ?? []));
  const apart = (id: number, level: number) => {
    const name = nameOf(id);
    return talentIds.has(id) || (name !== undefined && (ENGRAVE.test(name) || (level === 1 && (runes.has(name) || talents.has(name)))));
  };
  const once = (ids: number[]) => {
    const seen = new Set<string>();
    return ids.filter((id) => {
      const name = nameOf(id);
      if (name === undefined) return true;
      const key = `${name}#${ranks.get(id) ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  return {
    levels: levels.map(({ level, spells }) => ({ level, spells: once(spells.filter((id) => !apart(id, level))) })).filter((l) => l.spells.length > 0),
    apart: once(levels.flatMap(({ level, spells }) => spells.filter((id) => apart(id, level)))),
  };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { class: slug } = await params;
  if (!isTalentClass(slug)) return { robots: { index: false, follow: true } };
  const name = classLabel(slug);
  return {
    ...pageMetadata({
      title: `WoW Forever ${name} Spells by Level`,
      description: `The ${name} spells on the class's own skill lines in the WoW: Forever game files, by the level the files give each one, linking every spell's page.`,
      path: `/classes/${slug}/spells`,
    }),
    // Ranks, talents and helper spells mixed as the files have them, with names from the files alone: kept out of
    // search until players confirm what a trainer teaches.
    robots: { index: false, follow: true },
  };
}

/**
 * A class's spells by the level the game files give each (lib/class-hub.ts, classSpellLevels): the spells on its class
 * skill lines, which mix ranks, talents, passives and helper spells, as the files do. The names follow the spell name
 * rule (docs/DATA_POLICY.md): the files' own, with the unconfirmed marker, and "Spell N" where there is none.
 */
export default async function ClassSpellsPage({ params }: Params) {
  const { class: slug } = await params;
  if (!isTalentClass(slug)) notFound();
  const name = classLabel(slug);
  const byLevel = classSpellLevels(slug);
  const unleveled = byLevel.unleveled;
  const [names, assets, catalog] = await Promise.all([loadSpellNames(CLIENT_LAYER.build.version), loadSiteAssets(), loadCatalog(slug)]);
  const talentIds = new Set(catalog.nodes.flatMap((n) => n.entries.flatMap((e) => e.spellId ?? [])));
  const nameOf = (id: number) => names?.names.get(id) || undefined;
  // Ranks of one spell are told apart by their rank, from the files' rank chain or the same name's levels.
  const ranks = classSpellRanks(nameOf);
  const { levels, apart } = splitTalentsAndRunes(byLevel.levels, talentIds, nameOf, ranks);
  const count = levels.reduce((n, l) => n + l.spells.length, 0);
  // The class hub counts every spell with a level; this page says where each of those went.
  const placed = byLevel.levels.reduce((n, l) => n + l.spells.length, 0);
  const repeats = placed - count - apart.length;
  // The rank sits on the name's line, so a ranked spell is no taller than an unranked one and the grid's rows stay even.
  const item = (id: number) => (
    <li key={id} className="min-w-0">
      <NameCell href={`/database/spells/${id}`} icon={assets?.spellIcons.get(id)} after={ranks.has(id) && <span className="shrink-0 text-meta text-fg-2">{`Rank ${ranks.get(id)}`}</span>}>{names?.names.get(id) || unnamed("spell", id)}</NameCell>
    </li>
  );

  return (
    <Container>
      <PageHeader
        trail={[...trailFor("/classes")!, { name, path: `/classes/${slug}` }, { name: "Spells by level", path: `/classes/${slug}/spells` }]}
        title={<><span className={CLASS_TEXT[slug]}>{name}</span> spells by level</>}
        lede={`${placed} ${name} spells have a level in the game files: ${count} listed by level, lowest first, ${apart.length} talents apart${repeats > 0 ? `, and ${repeats} that repeat a name and rank at one level, shown once` : ""}.`}
      />
      <ClassNavigation slug={slug} current="abilities" />
      <ListNote files>
        {`The spells on the ${name}'s own skill lines in build ${SPELLS_BUILD}: ranks, passives and helper spells as the files have them, unconfirmed. Talents, which the files put at level 1, are listed apart at the end; runes, pet abilities and procs have none. Nothing in the files says which a trainer teaches or what it costs. `}
        {!names && "The spell names could not be read, so each spell is listed by number. "}
        {unleveled > 0 && <>{`${unleveled} more ${name} spells have no level in the files: `}<Link href={`/database/spells?class=${slug}`} className={LINK}>{`every ${name} spell`}</Link>{" lists them. "}</>}
      </ListNote>
      <div className="mt-6 space-y-6">
        {levels.map(({ level, spells }) => (
          <section key={level} aria-labelledby={`level-${level}`}>
            <h2 id={`level-${level}`} className="border-b border-line pb-1 text-sm font-semibold text-fg">{`Level ${level}`}</h2>
            <ul className="mt-2 grid gap-x-6 gap-y-1.5 text-cell sm:grid-cols-2 lg:grid-cols-3">{spells.map(item)}</ul>
          </section>
        ))}
        {apart.length > 0 && (
          <section aria-labelledby="talents-runes">
            <h2 id="talents-runes" className="border-b border-line pb-1 text-sm font-semibold text-fg">Talents (no trainer level)</h2>
            <ul className="mt-2 grid gap-x-6 gap-y-1.5 text-cell sm:grid-cols-2 lg:grid-cols-3">{apart.map(item)}</ul>
          </section>
        )}
      </div>
    </Container>
  );
}
