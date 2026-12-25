import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { GameCard } from "@/components/game/GameCard";
import { Card, Container, PageHeader, SectionHeading } from "@/components/ui";
import { GearAcquisition } from "@/app/tools/item-compare/gear-acquisition";
import { gearAlternatives } from "@/app/tools/item-compare/gear-finder";
import { classSlugOfName, isGearSlot, wornGearSlots } from "@/app/tools/item-compare/gear-slots";
import { classText } from "@/app/players/player-view";
import { realmHouseHref, realmHouseParams } from "@/app/tools/auctions/RealmHousePicker";
import { armoryCharacterPath, armoryGearPath, armoryOn, classTokenOfName, regionLabel } from "@/lib/armory";
import { trailFor } from "@/lib/breadcrumbs";
import { loadEquippedItems } from "@/lib/equipped-item-tips";
import { loadItemTips, loadSiteAssets, readItemLevels, unknownItemIcon } from "@/lib/game-assets";
import { itemCategoryOf } from "@/lib/item-categories";
import { loadItemIcons } from "@/lib/item-icons";
import { withReported } from "@/lib/item-names";
import { itemTooltip } from "@/lib/item-tooltip";
import { shownItemName } from "@/lib/items";
import { loadReportedItemFacts } from "@/lib/rollup-compute";
import { loadShownNames } from "@/lib/shown-item-names";
import { ArmoryCredit, first, link, NOINDEX, Unreachable } from "../../../parts";
import { loadCharacter } from "../character-data";
import { Candidates, type WornLevel } from "./candidates";
import { SlotTiles } from "./slot-tiles";

// Read the public character on every request. This deeper Armory path is outside the profile's edge cache.
export const dynamic = "force-dynamic";
const TITLE = "Gear alternatives";
export const metadata: Metadata = { title: TITLE, robots: NOINDEX };

type Search = Record<string, string | string[] | undefined>;

export default async function ArmoryGearPage({ params, searchParams }: {
  params: Promise<{ region: string; slug: string }>;
  searchParams: Promise<Search>;
}) {
  if (!armoryOn()) notFound();
  const { region, slug } = await params;
  // A hidden or unknown character stops here, before any item data is read.
  const character = await loadCharacter(region, slug);
  if (character === null) notFound();
  if (character === "unreachable") return <Container width="reading">
    <PageHeader title={TITLE} trail={trailFor("/armory")!} />
    <Unreachable />
    <ArmoryCredit at={null} />
  </Container>;

  const cls = classSlugOfName(character.class);
  const slots = wornGearSlots(character.equipment);
  if (character.level !== 60 || !cls || !slots.length) notFound();
  const search = await searchParams;
  const rawSlot = first(search.slot)?.trim().toLowerCase() ?? "";
  const picked = isGearSlot(rawSlot) ? slots.find(([s]) => s === rawSlot) : undefined;
  const path = armoryGearPath(character.region, character.slug);
  const name = `${character.name} ${character.surname}`;
  const profile = armoryCharacterPath(character.region, character.slug);
  const { realm, house } = realmHouseParams(search);
  const header = <>
    <p className="mb-1"><Link href={profile} className={`inline-flex min-h-11 items-center text-control sm:min-h-8 ${link}`}>Back to {name}</Link></p>
    <PageHeader title={TITLE} trail={[...trailFor("/armory")!, { name, path: profile }, { name: TITLE, path }]}
      lede={<>
        {name} · {regionLabel(character.region)} · <span className={classText(classTokenOfName(character.class))}>{character.class}</span>.
        {" "}Compare an equipped item with another this class can wear at level 60. The list is not ranked.
      </>} />
  </>;
  // The tiles draw the equipped items only, which this public character's page already shows with their icons.
  const chooser = (icons: ReadonlyMap<number, string>, unknownIcon: string | null) => <section aria-labelledby="gear-slots" className="mb-4">
    <SectionHeading id="gear-slots" size="data">Pick a slot</SectionHeading>
    <SlotTiles slots={slots} picked={picked?.[0]} icons={icons} unknownIcon={unknownIcon} href={(s) => realmHouseHref(path, { slot: s }, realm, realm ? house : null)} />
    {(picked || !rawSlot) && <p className="mt-2 text-meta text-muted">Neck, rings, trinkets and weapons are not covered yet.</p>}
  </section>;
  const wornIds = slots.map(([, item]) => item.itemId);

  if (!picked) {
    const assets = await loadSiteAssets();
    return <Container width="data">
      {header}
      {rawSlot && <p className="mb-3 text-sm text-fg-2">
        Gear alternatives cover equipped armor: head, shoulders, back, chest, wrists, hands, waist, legs and feet.
        Neck, rings, trinkets and weapons are not covered yet.
      </p>}
      {chooser(await loadItemIcons(assets, wornIds), assets && unknownItemIcon(assets.base))}
    </Container>;
  }

  const [slot, worn] = picked;
  const rawId = first(search.b)?.trim() ?? "";
  const chosenId = /^[1-9]\d{0,8}$/.test(rawId) ? Number(rawId) : null;
  const [shown, assets] = await Promise.all([loadShownNames(), loadSiteAssets()]);
  const [gear, equipped] = await Promise.all([
    gearAlternatives(cls, slot, worn.itemId, chosenId, first(search.q)?.trim().slice(0, 60) ?? "", shown, (ids) => readItemLevels(assets, ids), worn.name || `Item ${worn.itemId}`),
    loadEquippedItems(assets, [worn], undefined, true),
  ]);
  if (!gear) notFound();
  const wornTip = equipped.tips.get(worn.itemId);
  const chosen = gear.chosen;
  let candidate: ReturnType<typeof itemTooltip> | null = null;
  if (chosen) {
    // Only the public, class- and level-compatible selection can cause a candidate tooltip or fact read.
    const files = (await loadItemTips(assets, [chosen.id])).get(chosen.id);
    if (files) {
      const report = await loadReportedItemFacts(chosen.id);
      const tip = report.unreachable ? files : withReported(files, report);
      candidate = itemTooltip({
        id: chosen.id, tip, category: itemCategoryOf(chosen.id),
        name: shownItemName(chosen.id, shown.agreed, shown.matched?.names, tip),
        namesQuality: shown.matched?.names.get(chosen.id)?.quality,
      });
    }
  }

  const icons = await loadItemIcons(assets, [...wornIds, ...gear.candidates.map((item) => item.id)]);
  const unknownIcon = assets && unknownItemIcon(assets.base);
  // The level the character's page shows: Blizzard's where the read had one, else the game files'.
  const fileLevel = equipped.levels.get(worn.itemId);
  const wornLevel: WornLevel = worn.level ? { level: worn.level, source: "armory" } : fileLevel ? { level: fileLevel, source: "files" } : null;

  return <Container width="data">
    {header}
    {chooser(icons, unknownIcon)}
    {/* Written in the order a phone reads it: the list, the alternative, the equipped item. Wider, the equipped item comes first. */}
    <div className="mb-6 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,4fr)_minmax(0,3fr)_minmax(0,3fr)]">
      <Candidates gear={gear} wornLevel={wornLevel} icons={icons} unknownIcon={unknownIcon} search={search} path={path} />
      <Card as="section" aria-labelledby="gear-alternative" padding="sm" className="space-y-2 sm:order-2">
        <SectionHeading id="gear-alternative" size="data">Alternative</SectionHeading>
        {!chosen ? <p className="text-sm text-fg-2">{gear.chosenUnread ? "The requirements of the picked item could not be read. Try again later." : rawId ? "Choose an eligible item from the results." : "Pick an item from the list to see it here."}</p> : <>
          {candidate ? <GameCard card={candidate.card} links={candidate.links} />
            : <p className="text-sm text-fg-2">{chosen.name}. The tooltip is unavailable.</p>}
          <p className="flex flex-wrap items-center gap-x-4 text-meta">
            <a href={`#gear-acquisition-${chosen.id}`} className={`inline-flex min-h-11 items-center sm:min-h-8 ${link}`}>Where to get it</a>
            <Link href={`/database/items/${chosen.id}`} className={`inline-flex min-h-11 min-w-0 items-center sm:min-h-8 ${link}`}>Open {chosen.name}</Link>
          </p>
        </>}
      </Card>
      <Card as="section" aria-labelledby="gear-worn" padding="sm" className="space-y-2 sm:order-1">
        <SectionHeading id="gear-worn" size="data">Equipped</SectionHeading>
        {wornTip ? <GameCard card={{ title: wornTip.name, color: wornTip.color, icon: wornTip.icon, lines: wornTip.lines, foot: wornTip.label }} />
          : <p className="text-sm text-fg-2">{gear.worn.name}. This Armory read has no tooltip for it.</p>}
        <ArmoryCredit at={character.fetchedAt} />
      </Card>
    </div>
    {chosen && <GearAcquisition itemId={chosen.id} facts={shown.facts} path={path}
      search={{ slot, b: String(chosen.id), q: gear.query || undefined, realm: search.realm, house: search.house }} />}
  </Container>;
}
