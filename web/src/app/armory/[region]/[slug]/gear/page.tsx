import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { GameCard } from "@/components/game/GameCard";
import EntityLink from "@/components/EntityLink";
import { Card, Container, PageHeader, SectionHeading } from "@/components/ui";
import { GearAcquisition } from "@/app/tools/item-compare/gear-acquisition";
import { gearAlternatives, GearPicker } from "@/app/tools/item-compare/gear-finder";
import { classSlugOfName, isGearSlot, wornGearSlots } from "@/app/tools/item-compare/gear-slots";
import { armoryCharacterPath, armoryGearPath, armoryOn, slotLabel } from "@/lib/armory";
import { trailFor } from "@/lib/breadcrumbs";
import { loadEquippedItems } from "@/lib/equipped-item-tips";
import { loadItemLevels, loadItemTips, loadSiteAssets } from "@/lib/game-assets";
import { itemCategoryOf } from "@/lib/item-categories";
import { withReported } from "@/lib/item-names";
import { itemTooltip } from "@/lib/item-tooltip";
import { shownItemName } from "@/lib/items";
import { loadReportedItemFacts } from "@/lib/rollup-compute";
import { loadShownNames } from "@/lib/shown-item-names";
import { ArmoryCredit, first, link, NOINDEX, Unreachable } from "../../../parts";
import { loadCharacter } from "../character-data";
import { unnamed } from "@/lib/unnamed";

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
  const header = <PageHeader title={TITLE} lede="Compare an equipped item with another your class can wear at level 60. The list is not ranked."
    trail={[...trailFor("/armory")!, { name, path: armoryCharacterPath(character.region, character.slug) }, { name: TITLE, path }]} />;
  const chooser = <nav aria-label="Equipped slots" className="mb-4 flex flex-wrap gap-2">
    {slots.map(([s, item]) => <Link key={s} href={`${path}?slot=${s}`} prefetch={false} className="btn" aria-current={picked?.[0] === s ? "page" : undefined}>
      {slotLabel(item.slot)} · {item.name || unnamed("item", item.itemId)}
    </Link>)}
  </nav>;

  if (!picked) return <Container width="data">
    {header}
    {rawSlot && <p className="mb-3 text-sm text-fg-2">
      Gear alternatives cover equipped armor: head, shoulders, back, chest, wrists, hands, waist, legs and feet.
      Neck, rings, trinkets and weapons are not covered yet.
    </p>}
    <p className="mb-3 text-sm text-fg-2">Choose an equipped slot.</p>
    {chooser}
    <p className="text-meta"><Link href={armoryCharacterPath(character.region, character.slug)} className={link}>Back to {name}</Link></p>
  </Container>;

  const [slot, worn] = picked;
  const rawId = first(search.b)?.trim() ?? "";
  const chosenId = /^[1-9]\d{0,8}$/.test(rawId) ? Number(rawId) : null;
  const [shown, assets] = await Promise.all([loadShownNames(), loadSiteAssets()]);
  const [gear, equipped] = await Promise.all([
    gearAlternatives(cls, slot, worn.itemId, chosenId, first(search.q)?.trim().slice(0, 60) ?? "", shown, (ids) => loadItemLevels(assets, ids), worn.name || unnamed("item", worn.itemId)),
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

  return <Container width="data">
    {header}
    {chooser}
    <div className="mb-6 grid items-start gap-4 sm:grid-cols-2">
      <Card className="space-y-2">
        <SectionHeading id="gear-worn">Equipped</SectionHeading>
        {wornTip ? <GameCard card={{ title: wornTip.name, color: wornTip.color, icon: wornTip.icon, lines: wornTip.lines, foot: wornTip.label }} />
          : <p className="text-sm text-fg-2">{gear.worn.name}. This Armory read has no tooltip for it.</p>}
        <ArmoryCredit at={character.fetchedAt} />
      </Card>
      <Card className="space-y-3">
        <GearPicker gear={gear} search={search} path={path} />
        {rawId && !chosen && <p className="text-sm text-fg-2">Choose an eligible item from the results.</p>}
        {chosen && <section className="space-y-2" aria-labelledby="gear-alternative">
          <SectionHeading as="h3" id="gear-alternative">Alternative · Everloot</SectionHeading>
          {candidate ? <GameCard card={candidate.card} links={candidate.links} />
            : <p className="text-sm text-fg-2"><EntityLink kind="item" id={chosen.id} name={chosen.name} />. The tooltip is unavailable.</p>}
        </section>}
      </Card>
    </div>
    {chosen && <GearAcquisition itemId={chosen.id} facts={shown.facts} path={path}
      search={{ slot, b: String(chosen.id), q: gear.query || undefined, realm: search.realm, house: search.house }} />}
  </Container>;
}
