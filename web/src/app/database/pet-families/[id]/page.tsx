import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { EntityIcon } from "@/components/game/EntityIcon";
import GameIcon from "@/components/game/GameIcon";
import { DataTable, Tabs, TooltipFrame } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import { parseSegment } from "@/lib/completion-lists";
import { loadSiteAssets, loadSpellNames } from "@/lib/game-assets";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { pageMetadata } from "@/lib/seo";
import { spellNumbers, spellRank, spellRanks } from "@/lib/spell-card";
import { petFamiliesBuild, petFamilyEntries, petFamilyHref } from "@/lib/world-events";
import { CLIENT_LABEL } from "@kb/edges";
import { EmptyTab, EntityPage, LINK } from "../../entity";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const entryOf = (segment: string) => {
  const id = parseSegment(segment);
  return id === null ? undefined : petFamilyEntries()?.find((f) => f.id === id);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const family = entryOf((await props.params).id);
  if (!family) return { robots: { index: false, follow: true } };
  return {
    ...pageMetadata({ title: `${family.name} (hunter pet family)`, description: `The ${family.name} hunter pet family in WoW: Forever and the abilities on its skill line. ${CLIENT_LABEL}.`, path: petFamilyHref(family.id, family.name), image: `${petFamilyHref(family.id, family.name)}/opengraph-image` }),
    robots: { index: true, follow: true },
  };
}

/**
 * One row per rank chain in the files, named after the lowest rank the page may name; a spell outside every chain
 * shares a row with the unchained spells of its shown name, else keeps its own.
 */
interface Ability { key: string; name: string | null; ids: number[] }

/** A rank's number is its place in the files' chain, as on the spell's own page, even when an earlier rank is not listed here. */
const rankOf = (ability: Ability, id: number) => spellRank(id) ?? ability.ids.indexOf(id) + 1;

/** An ability's ranks as links to their own spell pages; one rank is the ability itself. */
function Ranks({ ability }: { ability: Ability }) {
  if (ability.ids.length < 2 && spellRank(ability.ids[0]!) === undefined) return <span className="text-muted">One rank</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-muted sm:hidden">Ranks</span>
      {ability.ids.map((id) => <Link key={id} prefetch={false} href={`/database/spells/${id}`} aria-label={`${ability.name ?? `Spell ${ability.ids[0]}`} rank ${rankOf(ability, id)}`} className={`${LINK} tabular-nums`}>{rankOf(ability, id)}</Link>)}
    </span>
  );
}

export default async function PetFamilyPage(props: Props) {
  const { id: segment } = await props.params;
  const family = entryOf(segment);
  if (!family) notFound();
  const path = petFamilyHref(family.id, family.name);
  if (`/database/pet-families/${segment}` !== path) permanentRedirect(path);
  const [assets, names] = await Promise.all([loadSiteAssets(), family.spellIds.length ? loadSpellNames(CLIENT_LAYER.build.version) : null]);
  const abilities = new Map<string, Ability>();
  // Every family's skill line carries one passive spell the game scales pets with: not an ability a hunter teaches or uses.
  for (const id of family.spellIds.filter((spell) => !spellNumbers(spell)?.passive)) {
    const name = names?.names.get(id) ?? null;
    const first = spellRanks(id)[0];
    const key = first !== undefined ? `chain-${first}` : name ?? `#${id}`;
    const row = abilities.get(key) ?? { key, name: null, ids: [] };
    row.ids.push(id);
    abilities.set(key, row);
  }
  // Ranks in the order the files chain them (a later rank can have a lower id), an unchained spell by its id.
  for (const row of abilities.values()) {
    const chain = spellRanks(row.ids[0]!);
    row.ids.sort((a, b) => chain.indexOf(a) - chain.indexOf(b) || a - b);
    row.name = row.ids.map((id) => names?.names.get(id)).find(Boolean) ?? null;
  }
  const rows = [...abilities.values()].sort((a, b) => (a.name ?? "~").localeCompare(b.name ?? "~") || a.ids[0]! - b.ids[0]!);
  const trail = [...(trailFor("/database/pet-families") ?? []), { name: family.name, path }];
  const summary = [
    "A hunter pet family in WoW: Forever.",
    "No player report confirms pet families yet.",
    rows.length ? `The game files list ${rows.length} ${rows.length === 1 ? "ability" : "abilities"} for it.` : "The game files list no abilities for it.",
    "The name is shown from the game files; players have not reported it yet.",
  ];
  return (
    <EntityPage
      name={family.name}
      jsonLd={{ name: family.name, path, identifier: `pet-family:${family.id}` }}
      header={{
        trail, title: family.name,
        icon: <EntityIcon src={assets?.familyIcons.get(family.id)} unconfirmed />,
        meta: ["Hunter pet family", <span key="id" className="tabular-nums">ID {family.id}</span>],
      }}
      box={<TooltipFrame name={family.name} label={`${family.name}, ${CLIENT_LABEL.toLowerCase()}`}><p>Hunter pet family</p></TooltipFrame>}
      facts={[
        { label: "Tamed by", value: <Link href="/classes/hunter" className={LINK}>Hunters</Link> },
        { label: "Abilities", value: rows.length, numeric: true },
        { label: "Build", value: petFamiliesBuild() ?? "Unrecorded", numeric: true },
      ]}
      summary={summary}
      main={<Tabs
        label={`${family.name}: relations`}
        tabs={[{
          id: "abilities", label: "Abilities", count: rows.length,
          panel: rows.length ? (
            <DataTable
              dense
              caption={`Abilities of the ${family.name} family, ${CLIENT_LABEL.toLowerCase()}`}
              columns={[
                {
                  key: "name", header: "Ability", cell: (a) => {
                    const icon = assets?.spellIcons.get(a.ids[0]!);
                    return (
                      <span className="inline-flex items-center gap-2">
                        {icon && <GameIcon src={icon} size={20} />}
                        <Link prefetch={false} href={`/database/spells/${a.ids[0]}`} className={LINK}>{a.name ?? `Spell ${a.ids[0]}`}</Link>
                      </span>
                    );
                  },
                },
                { key: "ranks", header: "Ranks", cell: (a) => <Ranks ability={a} /> },
              ]}
              rows={rows}
              rowKey={(a) => a.key}
              meta={(a) => <Ranks ability={a} />}
            />
          ) : <EmptyTab players={false} action={null} message="The game files list no abilities for this family." />,
        }]}
      />}
      openData={{ report: { type: "Hunter pet family", id: family.id, path }, text: [`${family.name} (hunter pet family ${family.id})`, ...summary, `Source: https://everloot.app${path}`].join("\n") }}
    />
  );
}
