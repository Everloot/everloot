import type { Metadata } from "next";
import { Container, DataTable, DataTitle } from "@/components/ui";
import { loadSiteAssets } from "@/lib/game-assets";
import { pageMetadata } from "@/lib/seo";
import { petFamilyEntries, petFamilyHref } from "@/lib/world-events";
import { CLIENT_LABEL } from "@kb/edges";
import { idColumn, listColumns, ListNote, NameCell, nameOrder, phoneLine, plural, sortRows, Unreadable } from "../list-parts";

export const metadata: Metadata = pageMetadata({
  title: "WoW Forever Hunter Pet Families",
  description: "The hunter pet families in WoW: Forever, each with the abilities on its own skill line. From the game files.",
  path: "/database/pet-families",
});
export const dynamic = "force-dynamic";

/** Every hunter pet family the game files list, with its icon where the manifest has one. */
export default async function PetFamilyListPage() {
  const all = petFamilyEntries();
  const rows = sortRows([...(all ?? [])], (f) => nameOrder(f.name), false, (f) => f.id);
  const assets = rows.length ? await loadSiteAssets() : null;
  const columns = listColumns<(typeof rows)[number]>([
    { key: "name", header: "Name", cell: (f) => <NameCell linked href={petFamilyHref(f.id, f.name)} icon={assets?.familyIcons.get(f.id)}>{f.name}</NameCell> },
    { key: "abilities", header: "Spells on its skill line", numeric: true, cell: (f) => f.spellIds.length, value: (f) => f.spellIds.length, phone: (f) => plural(f.spellIds.length, "spell") },
    idColumn((f) => f.id, false),
  ], rows);
  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Hunter pet families" />
        <ListNote files>Every family a hunter can tame, as the game files list it: the families that eat. A warlock&apos;s demons are left out. {CLIENT_LABEL}.</ListNote>
        <DataTable
          dense
          caption={`Hunter pet families in the game files: ${rows.length}`}
          columns={columns}
          rows={rows}
          rowKey={(f) => String(f.id)}
          meta={phoneLine(columns)}
          empty={all === null ? <Unreadable>The game files could not be read just now, so this list is unrecorded.</Unreadable> : <p className="py-4 text-cell text-fg-2">No pet family is in the game files read so far.</p>}
        />
      </article>
    </Container>
  );
}
