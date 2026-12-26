import type { Metadata } from "next";
import Link from "@/components/Link";
import GameIcon from "@/components/game/GameIcon";
import { Card, Container, PageHeader, SectionHeading } from "@/components/ui";
import { TOOL_LINES, toolGroups } from "@/data/tools";
import { classAndProfessionIcons, emblems, loadSiteAssets, poiIcons, type SiteAssets } from "@/lib/game-assets";
import { trailFor } from "@/lib/breadcrumbs";
import { guildsOn } from "@/lib/guild-switch";
import type { PoiIcons } from "@/lib/map-marks";
import { pageMetadata } from "@/lib/seo";

const description = "Every Everloot tool for WoW: Forever: auction prices and guild boards, the raid, talent and profession planners, guides, and the lists kept on your device.";

export const metadata: Metadata = pageMetadata({ title: "WoW Forever Tools", description, path: "/tools" });

/** Which game icon stands for each tool: a class, a profession, a faction crest, a map legend icon or a currency's icon,
 *  each from the game files. The first the asset upload has is used; a tool with none, or one added to the group
 *  later, shows its initial. */
type IconPick = { class: string } | { profession: string } | { faction: string } | { poi: keyof PoiIcons } | { currency: number };
const TOOL_ICONS: Record<string, IconPick[]> = {
  "/census": [{ poi: "service" }],
  "/rankings": [{ currency: 3468 }], // Rank Points
  "/tools/guild-board": [{ poi: "dungeon" }],
  "/rankings#guilds": [{ poi: "dungeon" }],
  "/tools/auctions": [{ currency: 3402 }], // Merchant's Favor, a gold coin
  "/tools/disenchanting": [{ profession: "Enchanting" }],
  "/addons": [{ profession: "Engineering" }],
  "/tools/raid": [{ poi: "raid" }, { class: "paladin" }],
  "/tools/talents": [{ class: "mage" }],
  "/tools/item-compare": [{ poi: "chest" }],
  "/tools/professions": [{ profession: "Blacksmithing" }],
  "/tools/professions/delivery-cost": [{ profession: "Tailoring" }], // crates and writs take crafted goods; no other tool uses this one
  "/tools/farming-routes": [{ poi: "herb" }, { profession: "Herbalism" }],
  "/tools/legacy": [{ poi: "quest" }],
  "/tools/gold-ledger": [{ currency: 3469 }], // Tarnished Undermine Real, a coin
  "/tools/builds": [{ poi: "trainer" }],
  "/tools/alts": [{ poi: "flight" }],
};

/** Each tool's icon URL, for the tools the asset upload has an icon for. */
function toolIcons(assets: SiteAssets | null): Map<string, string> {
  const { classes, professions } = classAndProfessionIcons(assets);
  const factions = emblems(assets).factions;
  const poi = poiIcons(assets);
  const url = (pick: IconPick) => ("class" in pick ? classes.find((c) => c.key === pick.class)?.icon
    : "profession" in pick ? professions.find((p) => p.key === pick.profession)?.icon
      : "faction" in pick ? factions.get(pick.faction)
        : "poi" in pick ? poi[pick.poi]
          : assets?.currencyIcons.get(pick.currency));
  const out = new Map<string, string>();
  for (const [href, picks] of Object.entries(TOOL_ICONS)) {
    const found = picks.map(url).find(Boolean);
    if (found) out.set(href, found);
  }
  return out;
}

/** One tool as a card: its game icon (or initial), its name and its one line. */
function ToolCard({ label, href, icon }: { label: string; href: string; icon: string | undefined }) {
  return (
    // The link's area covers the card, so the whole card opens the tool; the name is the link's text.
    <Card as="li" padding="sm" className="relative flex items-start gap-3 transition-colors focus-within:border-accent hover:border-accent">
      {icon
        ? <GameIcon src={icon} size={36} />
        : <span aria-hidden="true" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-line bg-canvas font-semibold text-muted">{label.charAt(0)}</span>}
      <div className="min-w-0 space-y-1">
        <Link href={href} className="font-semibold text-fg after:absolute after:inset-0 after:content-['']">{label}</Link>
        <p className="text-sm text-muted">{TOOL_LINES[href]}</p>
      </div>
    </Card>
  );
}

/** Every tool the header offers, as cards under the header's group names (Lookup, Tools, Guides, Profile), in the
 *  menus' order. A tool hidden until polished has no card; with the guild switch on, Guilds replaces the guild board. */
export default async function ToolsPage() {
  const icons = toolIcons(await loadSiteAssets());
  const groups = toolGroups(guildsOn()).filter((g) => g.links.length > 0);
  return (
    <Container>
      <PageHeader title="Tools" lede={description} trail={trailFor("/tools")!} />
      <div className="space-y-10">
        {groups.map((group) => (
          <section key={group.title} aria-labelledby={`tools-${group.title.toLowerCase()}`}>
            <SectionHeading id={`tools-${group.title.toLowerCase()}`}>{group.title}</SectionHeading>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.links.map((l) => <ToolCard key={l.href} label={l.label} href={l.href} icon={icons.get(l.href)} />)}
            </ul>
          </section>
        ))}
      </div>
    </Container>
  );
}
