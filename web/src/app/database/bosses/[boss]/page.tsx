import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { GAME_DATA_CREDIT } from "@everloot/protocol";
import { npcLootTable } from "@kb/loot-tables";
import { CLIENT_LABEL } from "@kb/edges";
import EntityLink from "@/components/EntityLink";
import { AgreementMeter, Badge, DataTable, Disclosure, Tabs, type Column, type Fact, type TabItem } from "@/components/ui";
import { bossEntries, bossEntry, bossHref, type BossEntry } from "@/lib/bosses";
import { trailFor } from "@/lib/breadcrumbs";
import { observedLine } from "@/lib/evidence";
import { entityTitle } from "@/lib/entity-meta";
import { loadingArt, loadSiteAssets } from "@/lib/game-assets";
import { loadItemLooks, lookHasCard } from "@/lib/item-look";
import { loadRenders } from "@/lib/game-renders";
import { difficultyLabel, difficultyList, instanceHref, instanceRows, instanceTitle, loadInstanceSightings, parseInstanceSegment } from "@/lib/instances";
import { PLACEHOLDER } from "@/lib/item-names";
import { npcNames } from "@/lib/names";
import { loadInstanceClears } from "@/lib/progression";
import { loadLootTables, loadWorldFacts } from "@/lib/rollup-compute";
import { pageMetadata } from "@/lib/seo";
import { utcDay } from "@/lib/time";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { EmptyTab, EntityArt, EntityPage, known, LINK, ModelPicture, Unreachable } from "../../entity";
import { lootPage, NpcLootPanel } from "../../loot-tables";
import { listHref } from "../../list-parts";
import { agreedNpc, agreedNpcsOf } from "@kb/world-pages";
import { tieBossesByName } from "@kb/instances";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ boss: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** The boss, from its instance's boss table with what players reported when storage answers; null for an id no listed instance has. */
async function find(segment: string): Promise<{ boss: BossEntry; unreachable: boolean; asOf?: Date } | null> {
  const id = parseInstanceSegment(segment);
  if (id === null) return null;
  const seen = await loadInstanceSightings();
  const boss = bossEntry(id, instanceRows(seen.unreachable ? {} : seen));
  return boss ? { boss, unreachable: seen.unreachable, asOf: seen.unreachable ? undefined : seen.asOf } : null;
}

/** The method note beside a creature tied by its name rather than by the encounter rows. */
const NAME_TIE = "Creature tied by matching name";

const kindOf = (boss: BossEntry) => (boss.instance.raid === null ? "Boss" : boss.instance.raid ? "Raid boss" : "Dungeon boss");

export async function generateMetadata(props: Props): Promise<Metadata> {
  const found = await find((await props.params).boss);
  if (!found) return { robots: { index: false, follow: true } };
  const { boss, unreachable } = found;
  const instance = instanceTitle(boss.instance);
  return {
    ...pageMetadata({
      title: entityTitle(boss.name, "boss"),
      description: `${boss.name}, a boss of ${instance} in WoW: Forever: its place in the instance, the creature players fought, its loot and its kills.`,
      path: bossHref(boss.id, boss.row.name),
      image: `${bossHref(boss.id, boss.row.name)}/opengraph-image`,
    }),
    // Storage down: noindex rather than cache a page without its player reports.
    robots: { index: !unreachable, follow: true },
  };
}

/**
 * One boss (a dungeon or raid encounter): where it is fought and in what order from the game files, and from player
 * reports the creature 3 installs tie to it, its kills, its loot (the creature's own loot table, as its NPC page and
 * the instance page show it) and linked characters' synced kills as counts. Names are the files' unless 3 installs
 * agree on one. The files of this build carry no encounter journal, so no abilities are listed.
 */
export default async function BossPage(props: Props) {
  const segment = (await props.params).boss;
  const dropPage = lootPage((await props.searchParams)?.drops);
  const found = await find(segment);
  if (!found) notFound();
  const { boss, unreachable } = found;
  const path = bossHref(boss.id, boss.row.name);
  if (`/database/bosses/${segment}` !== path) permanentRedirect(path);
  const title = boss.name;
  const listed = unreachable ? null : boss.row.boss;
  // A boss whose rows list no creature may still tie to one by its agreed name (tieBossesByName), which needs the
  // NPC names and loot tables.
  const byName = Boolean(listed && listed.npcIds.length === 0 && listed.name);
  const instance = boss.instance;
  const instanceName = instanceTitle(instance);
  const instancePath = instanceHref(instance.instanceMapId, instance.name);
  const instanceLink = <Link href={instancePath} className={LINK}>{instanceName}</Link>;

  // The creature's loot table, the same rows its NPC page shows; item names and icons as there.
  const wanted = Boolean(listed?.npcIds.length) || byName;
  const [loot, world, clears, renders, assets] = await Promise.all([
    wanted ? loadLootTables() : null,
    wanted ? loadWorldFacts() : null,
    loadInstanceClears(instance.instanceMapId),
    wanted ? loadRenders() : null,
    loadSiteAssets(),
  ]);
  const reported = listed && byName && loot && !loot.unreachable && world && !world.unreachable
    ? tieBossesByName([listed], agreedNpcsOf(world), (id) => loot.tables.sources.has(`npc:${id}`))[0]!
    : listed;
  const npcIds = reported?.npcIds ?? [];
  const tiedByName = reported?.tiedBy === "name";
  const tables = new Map(loot && !loot.unreachable ? npcIds.map((id) => [id, npcLootTable(loot.tables, id)]) : []);
  const droppedIds = [...tables.values()].flatMap((t) => t.rows.map((r) => r.itemId));
  // Each item's name, quality and icon as its own page and hover card show them (lib/item-look.ts).
  const look = droppedIds.length ? await loadItemLooks(assets, droppedIds) : null;
  const npcName = world && !world.unreachable ? npcNames(world) : new Map<number, string>();
  // The level 3 installs agree on for the first creature tied to the boss that has one.
  const level = world && !world.unreachable ? npcIds.map((id) => agreedNpc(id, world)?.level ?? null).find((l) => l !== null) ?? null : null;
  const creature = (id: number) => <EntityLink kind="npc" id={id} name={npcName.get(id) ?? `NPC ${id}`} />;
  // The first creature with a model picture; renders.json lists only creatures the site lists.
  const pictured = npcIds.find((id) => renders?.npcs.has(id));
  const picture = pictured === undefined ? undefined : renders?.npcs.get(pictured);
  const killsHere = clears?.bosses.find((b) => b.id === boss.id) ?? null;
  // The instance's loading screen is the top band's box, as on the instance page; no art in the upload, no box.
  const art = loadingArt(assets, instance.instanceMapId);

  const filesNote = (note: string) => <span className="ml-2 inline-flex items-baseline gap-1.5 text-meta text-muted"><Badge tone="files" />{note}</span>;
  const order = boss.order === null ? null : `${boss.order} of ${boss.total}`;
  const difficulty = boss.difficultyId !== null
    ? <>{difficultyLabel(boss.difficultyId)}{filesNote("in the files, for this encounter")}</>
    : instance.difficulties.length ? <>{difficultyList(instance.difficulties)}{filesNote("the instance's, in the files")}</> : PLACEHOLDER;
  const facts: Fact[] = [
    { label: "Instance", value: instanceLink },
    { label: "Type", value: kindOf(boss) },
    { label: "Order", value: order ?? PLACEHOLDER, numeric: order !== null },
    { label: "Difficulty", value: difficulty },
    ...(level !== null ? [{ label: "Level", value: level, numeric: true }] : []),
    // The addon's count from every install, apart from the linked characters' kills the Kills tab lists.
    // The installs that agree sit beside the count, so the two-column list never strands them under a label of their own.
    { label: "Kills reported by the addon", value: unreachable ? PLACEHOLDER : reported
      ? <span className="inline-flex items-center gap-2"><span>{reported.kills.toLocaleString("en-US")}</span><AgreementMeter count={reported.reporters} /></span>
      : known(null, boss.row.reported), numeric: Boolean(reported) },
    ...(reported ? [{ label: "Last seen", value: utcDay(reported.lastSeen) ?? PLACEHOLDER, numeric: true }] : []),
    { label: npcIds.length === 1 ? "Creature" : "Creatures", value: npcIds.length ? <span>{npcIds.map((id, i) => <span key={id}>{i > 0 && ", "}{creature(id)}</span>)}{tiedByName && <span className="ml-2 text-meta text-muted">{NAME_TIE}</span>}</span> : unreachable ? PLACEHOLDER : known(null, boss.row.reported) },
    { label: "Encounter ID", value: boss.id, numeric: true },
  ];

  const summary = [
    `A boss of ${instanceName}${order ? `, ${order} in the game files' order` : ""}.`,
    unreachable ? STORAGE_UNREACHABLE
      : reported ? `${observedLine([`${reported.kills.toLocaleString("en-US")} kills`], reported.lastSeen, Date.now())} Three installs agree.`
      : boss.row.reported ? `Not confirmed yet: ${boss.row.reported} of 3 installs reported it.`
      : "No install has reported this boss yet.",
    boss.filesName ? `${CLIENT_LABEL}: the name and order are read from the game files.` : "The name is the one 3 installs agree on.",
  ];

  type Other = BossEntry;
  // The instance's boss table, in its order: the same rows and order its Bosses tab shows.
  const others: Other[] = bossEntries(new Map([[instance.instanceMapId, instance]]));
  const otherColumns: Column<Other>[] = [
    { key: "order", header: "Order", numeric: true, cell: (b) => b.order ?? PLACEHOLDER },
    { key: "boss", header: "Boss", cell: (b) => (b.id === boss.id
      ? <span className="font-semibold text-fg">{b.name}</span>
      : <Link href={bossHref(b.id, b.row.name)} className={LINK}>{b.name}</Link>) },
  ];
  // The bosses either side of this one in the files' encounter order, for the header.
  const at = others.findIndex((b) => b.id === boss.id);
  const prev = at > 0 ? others[at - 1] : undefined;
  const next = at >= 0 ? others[at + 1] : undefined;
  const nav = (prev || next) && (
    <nav data-boss-nav aria-label={`Bosses of ${instanceName}`} className="flex flex-wrap gap-x-4 gap-y-1 text-meta">
      {prev && <Link href={bossHref(prev.id, prev.row.name)} rel="prev" className={LINK}>← {prev.name}</Link>}
      {next && <Link href={bossHref(next.id, next.row.name)} rel="next" className={LINK}>{next.name} →</Link>}
    </nav>
  );
  const noCreature = "Not reported yet: no creature is tied to this boss. Its loot shows once 3 installs report which creature they fought in the encounter, or agree on the name of the one creature it is named for. Kill and loot it with the addon running, then upload your saved file.";

  const lootTab: TabItem = {
      id: "loot", label: "Loot",
      panel: unreachable || loot?.unreachable ? <Unreachable />
        : npcIds.length === 0 ? <EmptyTab message={noCreature} reported={boss.row.reported} />
        : (
          <div className="space-y-4">
            {npcIds.map((id) => (
              <div key={id} data-boss-loot={id}>
                <p className="pt-1 text-meta">{creature(id)}{tiedByName && <span className="ml-2 text-muted">{NAME_TIE}</span>}</p>
                <NpcLootPanel
                  table={tables.get(id)!}
                  title={title}
                  dataAsOf={loot!.dataAsOf}
                  pages={{ page: dropPage, href: (page) => `${listHref(path, [["drops", page === 1 ? undefined : String(page)]])}#loot` }}
                  item={(itemId) => { const x = look!(itemId); return <EntityLink kind="item" id={itemId} name={x.name?.name} icon={x.icon} quality={x.quality} unconfirmed={x.name?.source === "files"} noCard={!lookHasCard(x)} />; }}
                />
              </div>
            ))}
          </div>
        ),
    };
  // The loot opens first when the creature's table has rows; otherwise it goes last, after the kills and the instance.
  const lootRows = [...tables.values()].some((t) => t.rows.length > 0);
  const tabs: TabItem[] = [
    ...(lootRows ? [lootTab] : []),
    ...(clears ? [{
      // The addon's count is a fact above; this tab is the Desktop App's synced kills of linked characters, a separate count.
      id: "kills", label: "Desktop App kills",
      panel: <>
        <p className="mb-2 text-meta text-muted">From the boss kills linked characters sync through the Everloot Desktop App, public on their armory pages; up to the 500 with the newest kills in {instanceName}. Counts only.</p>
        <p className="text-sm text-fg-2">
          {killsHere && killsHere.characters > 0
            ? `${killsHere.characters.toLocaleString("en-US")} linked ${killsHere.characters === 1 ? "character has" : "characters have"} killed this boss${killsHere.kills === null ? "." : `, ${killsHere.kills.toLocaleString("en-US")} ${killsHere.kills === 1 ? "kill" : "kills"} in all.`}`
            : "No linked character has a synced kill of this boss yet."}
        </p>
        {killsHere?.firstKillDay && <p className="mt-1 text-sm tabular-nums text-fg-2">First synced kill {utcDay(killsHere.firstKillDay) ?? PLACEHOLDER}</p>}
      </>,
    }] : []),
    {
      id: "instance", label: `In ${instanceName}`, count: others.length || undefined,
      panel: <DataTable dense caption={`Bosses of ${instanceName}, in the game files' order`} columns={otherColumns} rows={others} rowKey={(b) => String(b.id)} />,
    },
    ...(lootRows ? [] : [lootTab]),
  ];

  return (
    <EntityPage
      name={title}
      degraded={unreachable || !!loot?.unreachable || !!world?.unreachable}
      jsonLd={{ name: title, path, identifier: `boss:${boss.id}` }}
      header={{
        trail: [...trailFor("/database/bosses")!, { name: title, path }],
        title,
        meta: [kindOf(boss), instanceLink, <span key="id" className="tabular-nums">Encounter {boss.id}</span>, boss.filesName ? <Badge key="files" tone="files" /> : null],
        aside: nav || undefined,
      }}
      // The box is the instance's art when the upload has it; the name, the instance and the order are the header and facts.
      box={art && <EntityArt src={art.url} alt={`Loading screen of ${instanceName}`} width={art.width} height={Math.round((art.width * 9) / 16)} />}
      facts={facts}
      media={picture && <ModelPicture picture={picture} name={title} />}
      summary={summary}
      main={
        <div className="space-y-6">
          <Disclosure as="h2" summary="How this is counted">
            <p>The name, the instance and the order are the game files&apos; encounter list (DungeonEncounter), unconfirmed until 3 installs report the boss. The files of this build carry no encounter journal, so no abilities are listed.</p>
            <p>Kills and the creature: a boss is confirmed once 3 installs report its encounter ending; kills count every install&apos;s kills together, and the creature is the one 3 installs tie to the encounter. Forever does not name the creature when an encounter ends, so when no install ties one, the creature is the only one whose agreed name is the boss&apos;s, if it has a loot table or a boss or elite rank; a fight of several creatures stays untied.</p>
            <p>Loot: the loot table of that creature, the same rows its NPC page shows. Rates show from one install, marked reported at one, verified at two, confirmed at three or more.</p>
          </Disclosure>
          <Tabs label={`${title}: sections`} tabs={tabs} />
        </div>
      }
      openData={{ report: { type: "Boss", id: boss.id, path }, text: [`${title} (boss ${boss.id})`, ...summary, `Source: https://everloot.app${path}`].join("\n") }}
      credit={<p className="mt-3 text-meta text-muted">{GAME_DATA_CREDIT}</p>}
    />
  );
}
