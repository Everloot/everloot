import type { Metadata } from "next";
import LegacyPerks from "./LegacyPerks";
import { Container, PageHeader } from "@/components/ui";
import { LEGACY_PERKS } from "@/data/game-data/legacy-perks";
import { trailFor } from "@/lib/breadcrumbs";
import { pageMetadata } from "@/lib/seo";
import { loadPerkArt } from "./perk-art";

const TITLE = "WoW Forever Legacy Perk Planner";
const lede = "Plan ranks across the three WoW: Forever Legacy trees and share your build.";
const description = `${lede} Found in game files, unconfirmed.`;
const DEC_17_HOTFIXES = "https://us.forums.blizzard.com/en/wow/t/wow-forever-hotfixes-december-17-2026/2403040/28";

export const metadata: Metadata = pageMetadata({ title: TITLE, description, path: "/tools/legacy" });
// The deployed server can read private spell names and refreshed art after the static build.
export const revalidate = 3600;

export default async function LegacyPerksPage() {
  const { catalog, art } = await loadPerkArt(LEGACY_PERKS);
  return (
    <Container>
      <PageHeader trail={trailFor("/tools/legacy")!} title={TITLE} lede={lede} />
      <p data-legacy-hotfix className="mb-6 text-sm text-muted">
        <time dateTime="2026-12-17">Dec 17, 2026</time>: Blizzard fixed Conqueror of the Deeps credit for Del&rsquo;lynar
        Songwood and Sonya Darkhallow. Past clears count, but the Legacy Point comes only with your next full clear.{" "}
        <a href={DEC_17_HOTFIXES} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Blizzard hotfix notes</a>
      </p>
      <LegacyPerks catalog={catalog} art={art} />
    </Container>
  );
}
