import type { ReactNode } from "react";
import Link from "@/components/Link";
import { Card, EmptyState, SectionHeading } from "@/components/ui";
import { guildKey, type GuildSummary } from "@kb/guilds";
import type { GuildBoard } from "@kb/guild-board";
import { guildPath, guildSearchPrefix, loadGuildRealms, loadGuildSearch, loadRealmPage, type GuildData } from "@/lib/guilds";
import { realmSlugOf } from "@/lib/player-store";
import { realmChoice } from "@/lib/realms";
import { guildPickFacts, NOT_AVAILABLE_NOW, notHidden } from "@/lib/stored-tool-facts";

// What the guild board shows before a board is chosen: guilds to pick, and one published board as the example. All of
// it starts from guildPickFacts, the stored ladder under the same hide rules as a chosen board; the uploads are never
// read for it (#2399). The page holds the form back for none of it: these stream in after it. Without the ladder they
// say so; a read of the players table that fails only leaves its part out.
type Picks = Promise<GuildData | null>;

const LINK = "underline decoration-edge underline-offset-4 hover:decoration-fg";
const PICKS = 8;
const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

export const boardHref = (guild: string, realm: string) => `/tools/guild-board?${new URLSearchParams({ guild, realm })}`;

/** `realms`: every realm to tell a row's own apart from, or none when the heading above names it for all rows. */
function PickList({ label, guilds, realms }: { label: string; realms?: readonly string[]; guilds: readonly { guildName: string; realm: string; note?: ReactNode }[] }) {
  return (
    <ul role="list" aria-label={label} className="grid gap-2 sm:grid-cols-2">
      {guilds.map((g) => (
        <li key={guildKey(g.realm, g.guildName)}>
          <Link href={boardHref(g.guildName, g.realm)} rel="nofollow" className="flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-control border border-line bg-panel px-3 py-2 text-sm hover:border-edge">
            <span className="min-w-0 font-semibold text-fg [overflow-wrap:anywhere]">{g.guildName}</span>
            {realms && <span className="text-muted">{realmChoice(g.realm, realms)}</span>}
            {g.note && <span className="text-muted sm:ml-auto">{g.note}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const seen = (g: GuildSummary) => (g.membersSeen ? `${plural(g.membersSeen, "member")} seen` : undefined);

async function storedSearch(prefix: string, picks: Picks) {
  const data = await picks;
  if (!data) return { results: [], unreachable: true, partial: false };
  const found = await loadGuildSearch(prefix, data);
  return { ...found, results: found.results.filter(notHidden(data)) };
}

/** The guilds a name finds, on every realm, each a link to its board. */
export async function GuildMatches({ name, picks }: { name: string; picks: Picks }) {
  const prefix = guildSearchPrefix(name);
  if (!prefix) return <Card><p className="text-sm text-fg-2">A guild name has 2 to 24 letters. Check the spelling and try again.</p></Card>;
  const { results, unreachable, partial } = await storedSearch(prefix, picks).catch(() => ({ results: [], unreachable: true, partial: false }));
  if (unreachable) return <Card><p className="text-sm text-fg-2">Guilds cannot be searched right now. Try again later.</p></Card>;
  return (
    <section aria-labelledby="guild-matches" className="space-y-3">
      <SectionHeading id="guild-matches">{results.length > 0 ? "Pick the guild" : `No guild found for “${prefix}”`}</SectionHeading>
      {results.length > 0
        ? <PickList label="Guilds found" realms={results.map((g) => g.realm)} guilds={results.map((g) => ({ guildName: g.guildName, realm: g.realm, note: seen(g) }))} />
        : <p className="text-sm text-fg-2">Everloot lists a guild once one of its members is seen, or its kills or board are uploaded. If you know the realm, fill it in to open the board directly.</p>}
      {partial && <p className="text-sm text-muted">Some guilds could not be searched right now, so this list may be missing some.</p>}
    </section>
  );
}

/** The realm's guilds, or with none asked for the busiest realm's. */
async function seenGuilds(realm: string, data: GuildData): Promise<{ realm: string; guilds: GuildSummary[]; realms: string[] } | null> {
  let wanted = realm;
  let realms: Awaited<ReturnType<typeof loadGuildRealms>> = [];
  if (!wanted) {
    realms = await loadGuildRealms();
    wanted = [...realms ?? []].sort((a, b) => b.characters - a.characters)[0]?.realm ?? "";
  }
  const page = wanted ? await loadRealmPage(realmSlugOf(wanted), data) : null;
  return page && page !== "unreachable" ? { realm: page.realm, guilds: page.guilds.filter(notHidden(data)).slice(0, PICKS), realms: (realms ?? []).map((r) => r.realm) } : null;
}

/** Most to read first: agreed roster, then bosses, then the member count. */
const weight = (b: GuildBoard) => b.roster.length * 1000 + b.progression.length * 100 + (b.memberCount === null ? 0 : 1);

/**
 * The view with no guild named: guilds to pick and an example board, or what a board will hold while none is out. That
 * guide reads as "no board yet", so it is not what an unreadable ladder or hide list gets.
 */
export async function GuildPicks({ realm, picks }: { realm: string; picks: Picks }) {
  const data = await picks;
  if (!data) return <Card><p className="text-sm text-fg-2">{NOT_AVAILABLE_NOW}</p></Card>;
  const boards = [...data.boards.values()].sort((a, b) => weight(b) - weight(a) || a.guildName.localeCompare(b.guildName));
  const onRealm = realm ? boards.filter((b) => realmSlugOf(b.realm) === realmSlugOf(realm)) : boards;
  const popular = await seenGuilds(realm, data).catch(() => null);
  // Two realms can share a short name, so each is named against all the others this page knows of.
  const realms = [...boards.map((b) => b.realm), ...popular ? [popular.realm, ...popular.realms] : []];
  return (
    <div className="space-y-8">
      {onRealm.length > 0 && (
        <section aria-labelledby="guild-boards">
          <SectionHeading id="guild-boards">Guilds with a board</SectionHeading>
          <PickList label="Guilds with a board" realms={realms} guilds={onRealm.slice(0, PICKS)} />
        </section>
      )}
      {popular && popular.guilds.length > 0 && (
        <section aria-labelledby="guild-popular">
          <SectionHeading id="guild-popular" note="The guilds with the most members seen by Everloot. A board shows once two officers upload it.">
            {`Pick a guild on ${realmChoice(popular.realm, realms)}`}
          </SectionHeading>
          <PickList label={`Guilds on ${realmChoice(popular.realm, realms)}`} guilds={popular.guilds.map((g) => ({ guildName: g.guildName, realm: g.realm, note: seen(g) }))} />
        </section>
      )}
      {onRealm[0] ? <ExampleBoard board={onRealm[0]} realms={realms} /> : <BoardGuide />}
    </div>
  );
}

function ExampleBoard({ board, realms }: { board: GuildBoard; realms: readonly string[] }) {
  const bosses = board.progression.reduce((sum, row) => sum + row.bosses.length, 0);
  const { measured, roster } = board.gearCoverage;
  const rows: [string, string][] = [
    ["Members", board.memberCount === null ? "Not agreed yet" : board.memberCount.toLocaleString("en-US")],
    ["Roster", board.roster.length ? `${plural(board.roster.length, "member")} listed` : "Not agreed yet"],
    ["Bosses down", bosses ? `${bosses} in ${board.progression.map((row) => row.instance).join(", ")}` : "None agreed yet"],
    ["Loot", board.loot.length ? `${plural(board.loot.length, "item")} listed` : "None agreed yet"],
    ["Average item level", measured > 0 && board.averageItemLevel !== null ? `${board.averageItemLevel}, from ${measured} of ${plural(roster, "member")}` : "Not recorded yet"],
  ];
  return (
    <section aria-labelledby="guild-example" data-example>
      <SectionHeading id="guild-example" note="A published board, in short." action={<Link href={boardHref(board.guildName, board.realm)} rel="nofollow" className={LINK}>Open the full board</Link>}>
        {`Example: ${board.guildName} on ${realmChoice(board.realm, realms)}`}
      </SectionHeading>
      <Card>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
          {rows.map(([name, value]) => <div key={name} className="contents"><dt className="text-muted">{name}</dt><dd className="mb-2 text-fg [overflow-wrap:anywhere] sm:mb-0">{value}</dd></div>)}
        </dl>
      </Card>
    </section>
  );
}

const PARTS: [string, string][] = [
  ["Members", "How many are in the guild."],
  ["Roster", "Each member's name, rank, level and class."],
  ["Bosses down", "The bosses the guild has killed, by dungeon or raid."],
  ["Loot", "Which item went to whom, and from which boss."],
  ["Average item level", "Across the members whose gear is known."],
  ["Attendance", "Who was there on raid night."],
];

/** What a board holds, in words, for when there is none to show: no figures are made up for one. */
export function BoardGuide() {
  return (
    <section aria-labelledby="guild-guide" className="space-y-4">
      <SectionHeading id="guild-guide" note="Each part shows once two officers upload the same thing.">What a guild board shows</SectionHeading>
      <Card>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
          {PARTS.map(([name, text]) => <div key={name} className="contents"><dt className="font-semibold text-fg">{name}</dt><dd className="mb-2 text-fg-2 sm:mb-0">{text}</dd></div>)}
        </dl>
      </Card>
      <EmptyState message="Run the Everloot addon as an officer, and have a second officer do the same, to publish your guild's board." />
    </section>
  );
}

/** A chosen guild's own page, when Everloot has one: a board not yet published is then not the end of the road. */
export async function GuildPageLink({ guild, realm }: { guild: string; realm: string }) {
  const prefix = guildSearchPrefix(guild);
  if (!prefix) return null;
  const { results } = await storedSearch(prefix, guildPickFacts()).catch(() => ({ results: [] as GuildSummary[] }));
  const known = results.find((g) => guildKey(g.realm, g.guildName) === guildKey(realm, guild));
  return known ? (
    <p className="text-sm text-fg-2">
      <Link href={guildPath(known.realm, known.guildName)} className={LINK}>See {known.guildName}&apos;s guild page</Link> for the members and kills Everloot has seen.
    </p>
  ) : null;
}
