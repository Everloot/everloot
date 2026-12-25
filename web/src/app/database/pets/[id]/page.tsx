import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { collectionsBuild, petEntries, petHref } from "@/lib/collectibles";
import { parseSegment } from "@/lib/completion-lists";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import EntityLink from "@/components/EntityLink";
import { loadSiteAssets, loadSpellNames } from "@/lib/game-assets";
import { CollectiblePage, collectibleMetadata, FILES_NAME } from "../../collectible-page";
import { neighbours } from "../../short-page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const entryOf = (segment: string) => {
  const id = parseSegment(segment);
  return id === null ? undefined : petEntries()?.find((p) => p.id === id);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const pet = entryOf((await props.params).id);
  if (!pet) return { robots: { index: false, follow: true } };
  return collectibleMetadata({ name: pet.name, kind: "companion pet", path: petHref(pet.id, pet.name), about: `The ${pet.name} companion pet in WoW: Forever, summoned by spell ${pet.spellId}.` });
}

export default async function PetPage(props: Props) {
  const { id: segment } = await props.params;
  const pet = entryOf(segment);
  if (!pet) notFound();
  const path = petHref(pet.id, pet.name);
  if (`/database/pets/${segment}` !== path) permanentRedirect(path);
  const [assets, spellNames] = await Promise.all([loadSiteAssets(), loadSpellNames(CLIENT_LAYER.build.version)]);
  const summary = [
    "A companion pet in WoW: Forever.",
    "No player report confirms companion pets yet.",
    `The game files list it as pet species ${pet.id}, named by its creature (${pet.creatureId}) and summoned by spell ${pet.spellId}.`,
    FILES_NAME,
  ];
  const pets = petEntries() ?? [];
  const spell = <EntityLink kind="spell" id={pet.spellId} name={spellNames?.names.get(pet.spellId)} icon={assets?.spellIcons.get(pet.spellId)} />;
  return (
    <CollectiblePage
      list="/database/pets" path={path} name={pet.name} kind="Companion pet" id={pet.id}
      icon={assets?.petIcons.get(pet.id)}
      // The files give a pet its summoning spell and nothing else a player can use, so every pet page is a short one.
      meta={[<span key="spell">summoned by {spell}</span>]}
      short={{
        needs: ["How to get it.", "What it costs, if someone sells it."],
        more: { heading: "More pets", links: neighbours(pets, (p) => p.id === pet.id).map((p) => ({ href: petHref(p.id, p.name), name: p.name })), all: { href: "/database/pets", name: "All companion pets" } },
      }}
      facts={[
        { label: "Summoned by", value: spell },
        { label: "Creature", value: pet.creatureId, numeric: true },
        { label: "Build", value: collectionsBuild() ?? "Unrecorded", numeric: true },
      ]}
      summary={summary}
    />
  );
}
