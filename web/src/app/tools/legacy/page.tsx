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

export const metadata: Metadata = pageMetadata({ title: TITLE, description, path: "/tools/legacy" });
// The deployed server can read private spell names and refreshed art after the static build.
export const revalidate = 3600;

export default async function LegacyPerksPage() {
  const { catalog, art } = await loadPerkArt(LEGACY_PERKS);
  return (
    <Container>
      <PageHeader trail={trailFor("/tools/legacy")!} title={TITLE} lede={lede} />
      <LegacyPerks catalog={catalog} art={art} />
    </Container>
  );
}
