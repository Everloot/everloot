import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import { webApplicationJsonLd } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/Link";
import { handleGuildBoard } from "@kb/guild-board";
import { armoryOn } from "@/lib/armory";
import { guildSearchHref } from "@/lib/armory-guilds";
import { guildsOn } from "@/lib/guilds";
import { guildBoardFacts, guildPickFacts, isGuildHidden, NOT_AVAILABLE_NOW } from "@/lib/stored-tool-facts";
import { dataAgeLabel } from "@/lib/data-age";
import { trailFor } from "@/lib/breadcrumbs";
import { Card, Container, Disclosure, EmptyState, Field, PageHeader } from "@/components/ui";
import { BoardGuide, GuildMatches, GuildPageLink, GuildPicks } from "./Picks";

export const dynamic = "force-dynamic";

const HIDDEN_BOARD = "This guild asked to be hidden. Its board is not shown.";

const HEADING = "Guild board";
const lede = "Roster, bosses, loot and item level from officer uploads; a figure is public when two of them agree.";

export const metadata: Metadata = {
  ...pageMetadata({ title: "WoW Forever Guild Board", description: "Officer-published WoW: Forever guild roster, progression, loot and item level. A figure is public only when two uploads agree.", path: "/tools/guild-board" }),
};

/** The date of a stored ladder, or that there is none to read. */
const ladderAge = (stored: { dataAsOf: string | null } | null) => (stored ? dataAgeLabel(stored.dataAsOf) : "Data not available right now");

/** The date beside the picks: the ladder they come from, streamed in like them. */
async function PicksAge({ picks }: { picks: ReturnType<typeof guildPickFacts> }) {
  return ladderAge(await picks);
}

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
  // Without the guild pages there is no guild list to search or pick from: the form then needs both names.
  const listed = guildsOn();
  let answer: string | null = null;
  let meta: ReactNode;
  // Read once for the picks and the date beside them, and never waited for here.
  let picks: ReturnType<typeof guildPickFacts> | null = null;
  let pending = false;
  let hidden = false;
  if (guild.trim() && realm.trim()) {
    const stored = await guildBoardFacts();
    // Asked after the file is read, and always, so a guild hidden meanwhile is not shown and a hidden one is named as such
    // even when its file cannot be read.
    const asked = await isGuildHidden(guild, realm);
    hidden = asked === true;
    answer = hidden ? HIDDEN_BOARD : asked === null || !stored ? NOT_AVAILABLE_NOW : handleGuildBoard({ guildName: guild, realm }, stored.facts);
    // No officer upload of any kind yet: every board would read "no agreed" line by line.
    pending = asked === false && stored !== null && Object.values(stored.facts).every((rows) => rows.length === 0);
    meta = ladderAge(stored);
  } else if (listed) {
    picks = guildPickFacts();
    meta = <Suspense fallback="Checking the data date…"><PicksAge picks={picks} /></Suspense>;
  } else {
    meta = ladderAge(await guildBoardFacts());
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
              <Field label="Guild" name="guild" defaultValue={guild} required={!listed} />
              <Field label={listed ? "Realm (optional)" : "Realm"} name="realm" defaultValue={realm} required={!listed} />
            </div>
            {listed && <p className="text-sm text-muted">Not sure of the realm? Search the name alone and pick the guild.</p>}
            <button type="submit" className="btn btn-primary text-sm">Show the board</button>
          </form>
        </Card>

        {answer !== null && (pending && !hidden
          ? <EmptyState message="No guild board yet: a board fills in once two officers upload the same guild with the Everloot addon." />
          : <Card><pre className="whitespace-pre-wrap text-sm text-fg">{answer}</pre></Card>)}
        {/* Each of these streams in after the form and the board, which never wait for it. */}
        {answer !== null && listed && !hidden && <Suspense fallback={null}><GuildPageLink guild={guild} realm={realm} /></Suspense>}
        {answer === null && !listed && <BoardGuide />}
        {picks && (
          <Suspense fallback={<p role="status" className="text-sm text-muted">{guild.trim() ? "Looking for the guild…" : "Looking for guilds to show…"}</p>}>
            {guild.trim() ? <GuildMatches name={guild} picks={picks} /> : <GuildPicks realm={realm.trim()} picks={picks} />}
          </Suspense>
        )}

        <Disclosure summary="Why is there no single guild score?">
          <p>A combined guild score is not available; each component is shown separately.</p>
        </Disclosure>
      </div>
    </Container>
  );
}
