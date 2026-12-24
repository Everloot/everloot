import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import { webApplicationJsonLd } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/Link";
import { guildFactsFromRecords, handleGuildBoard } from "@kb/guild-board";
import { STORAGE_UNREACHABLE, STORAGE_UNREACHABLE_SHORT, uploadStore } from "@/lib/upload-store";
import { armoryOn } from "@/lib/armory";
import { guildSearchHref } from "@/lib/armory-guilds";
import { guildsOn, officerBoardState } from "@/lib/guilds";
import { dataAgeLabel } from "@/lib/data-age";
import { trailFor } from "@/lib/breadcrumbs";
import { Card, Container, Disclosure, EmptyState, Field, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const HIDDEN_BOARD = "This guild asked to be hidden. Its board is not shown.";

const HEADING = "Guild board";
const lede = "Roster, bosses, loot and item level from officer uploads; a figure is public when two of them agree.";

export const metadata: Metadata = {
  ...pageMetadata({ title: "WoW Forever Guild Board", description: "Officer-published WoW: Forever guild roster, progression, loot and item level. A figure is public only when two uploads agree.", path: "/tools/guild-board" }),
};

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function GuildBoardPage(
  props: {
    searchParams: Promise<{ guild?: string | string[]; realm?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const guild = one(searchParams.guild);
  const realm = one(searchParams.realm);
  let answer: string;
  let meta: string;
  let pending: boolean;
  if (guild.trim() && realm.trim()) {
    const corpus = await uploadStore.loadCorpus();
    const facts = corpus.unreachable ? null : guildFactsFromRecords(corpus.records);
    // A guild hidden through the guild hide form keeps its board off this page too (the hide is authoritative).
    const state = await officerBoardState(guild, realm);
    answer = state === "hidden" ? HIDDEN_BOARD : state === "unreachable" || !facts ? STORAGE_UNREACHABLE : handleGuildBoard({ guildName: guild, realm }, facts);
    // No officer upload of any kind yet: every board would read "no agreed" line by line.
    pending = facts !== null && Object.values(facts).every((rows) => rows.length === 0);
    meta = corpus.unreachable ? STORAGE_UNREACHABLE_SHORT : dataAgeLabel(corpus.dataAsOf);
  } else {
    // Without both names the board only needs the snapshot's time: no corpus, no guild facts are read.
    const mark = await uploadStore.loadCorpusMark();
    answer = handleGuildBoard({ guildName: guild, realm });
    pending = false;
    meta = mark.unreachable ? STORAGE_UNREACHABLE_SHORT : dataAgeLabel(mark.dataAsOf);
  }

  return (
    <Container>
      <JsonLd data={webApplicationJsonLd({ name: HEADING, path: "/tools/guild-board", description: lede })} />
      <PageHeader
        trail={trailFor("/tools/guild-board")!}
        title={HEADING}
        lede={lede}
        meta={<span>{meta}</span>}
        actions={(guildsOn() || armoryOn()) && <Link href={guildSearchHref()} className="btn">Find a guild</Link>}
      />

      <div className="space-y-8">
        <Card>
          <form method="get" className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Guild" name="guild" defaultValue={guild} />
              <Field label="Realm" name="realm" defaultValue={realm} />
            </div>
            <button type="submit" className="btn btn-primary text-sm">Show the board</button>
          </form>
        </Card>

        {pending
          ? <EmptyState message="No guild board yet: a board fills in once two officers upload the same guild with the Everloot addon." />
          : <Card><pre className="whitespace-pre-wrap text-sm text-fg">{answer}</pre></Card>}

        <Disclosure summary="Why is there no single guild score?">
          <p>A combined guild score is not available; each component is shown separately.</p>
        </Disclosure>
      </div>
    </Container>
  );
}
