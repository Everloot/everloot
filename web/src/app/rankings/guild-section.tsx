import Link from "@/components/Link";
import type { ReactNode } from "react";
import { Card, DataTable, Field, Pager, SectionHeading, type Column } from "@/components/ui";
import { FAMILIES } from "@/data/families";
import { regionLabel } from "@/lib/armory";
import { GUILD_HOME, guildSearchHref } from "@/lib/armory-guilds";
import { foundGuildPath, GUILD_FIND_PAGE, type FoundGuild, type GuildFind } from "@/lib/guild-merge";
import { factionLabel, guildSegment, LADDER_LINE } from "@/lib/guilds";
import type { GuildRealm } from "@/lib/player-store";
import { realmLabel } from "@/lib/realms";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { link, number } from "../guilds/parts";

/**
 * The guilds' one home on /rankings (docs/design/specs/2026-12-03-guilds-one-home.md): one search over the joined
 * guild list, the boards, then the cards. The form posts to /rankings#guilds, so the answer opens on this section.
 */

/** The search as the address gave it: the text typed, the realm slug, and what the rule made of them. */
export interface GuildSearchView {
  text: string;
  realm: GuildRealm | null;
  /** The text could not be searched: not 2 to 24 letters. */
  refused: boolean;
  find: GuildFind | null;
}

const where = (g: FoundGuild) => (g.armory ? `${regionLabel(g.armory.region)} ${g.armory.ruleset}` : g.addon.map((a) => a.realm).join(", "));
const faction = (g: FoundGuild) => g.armory?.faction ?? factionLabel(g.addon.find((a) => a.faction)?.faction ?? null) ?? "";
const members = (g: FoundGuild) => {
  if (g.armory) return `${number(g.armory.memberCount)} on the roster`;
  const seen = g.addon[0].membersSeen;
  return seen === null ? "" : `${number(seen)} seen by the addon`;
};

function columns(armorySearched: boolean): Column<FoundGuild>[] {
  return [
    {
      key: "guild", header: "Guild",
      cell: (g) => <Link href={foundGuildPath(g)} className={`${link} font-medium`}>{g.name}</Link>,
    },
    { key: "where", header: "Where", cell: where },
    { key: "faction", header: "Faction", nowrap: true, cell: faction },
    { key: "members", header: "Members", numeric: true, cell: members },
    // Only when the armory was searched is an addon-only guild known not to be read yet.
    ...(armorySearched ? [{ key: "state", header: "Blizzard", cell: (g: FoundGuild) => (g.armory ? "Read" : <span className="text-muted">Not read yet</span>) }] : []),
  ];
}

const meta = (armorySearched: boolean) => (g: FoundGuild) =>
  [where(g), faction(g), members(g), armorySearched && !g.armory ? "Not read from Blizzard yet" : ""].filter(Boolean).join(" · ");

function Results({ search }: { search: GuildSearchView }) {
  const { find, realm, text } = search;
  if (search.refused) return <p role="status" className="text-sm text-fg-2">Type 2 to 24 letters of the guild&apos;s name.</p>;
  if (!find) return null;
  const subject = text.trim() ? `starting with “${text.trim()}”` : "";
  const on = realm ? `on ${realmLabel(realm.realm)}` : "";
  const caption = ["Guilds", subject, on].filter(Boolean).join(" ");
  const pages = Math.ceil(find.total / GUILD_FIND_PAGE);
  const href = (page: number) => guildSearchHref({ guild: text, realm: realm ? guildSegment(realm.realm) : null, page });
  return (
    <div data-guild-results className="space-y-2">
      <p role="status" className="text-sm text-fg-2">
        {find.total === 0
          ? `No guild ${[subject, on].filter(Boolean).join(" ")} yet.`
          : `${number(find.total)} ${find.total === 1 ? "guild" : "guilds"} ${[subject, on].filter(Boolean).join(" ")}${pages > 1 ? `, page ${find.page} of ${pages}` : ""}.`}
        {find.partial && ` ${STORAGE_UNREACHABLE}`}
      </p>
      {find.rows.length > 0 && <DataTable dense caption={caption} columns={columns(find.armorySearched)} rows={find.rows} rowKey={(g) => g.id} meta={meta(find.armorySearched)} />}
      <Pager label="Guild search pages" page={find.page} pages={pages} href={href} nofollow />
    </div>
  );
}

export default function GuildSection({ search, realms, boards, laddersOpen }: { search: GuildSearchView; realms: GuildRealm[] | null; boards: ReactNode; laddersOpen: boolean }) {
  return (
    <section aria-labelledby="guilds" className="scroll-mt-20 space-y-4">
      <SectionHeading id="guilds" note="One list from Blizzard's API and the Everloot addon. A guild the addon saw joins Blizzard's guild of the same name in its realm's region and ruleset.">
        Guilds
      </SectionHeading>
      <form action={GUILD_HOME} method="get" role="search" aria-label="Find guild" className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1"><Field label="Guild name" name="guild" type="search" maxLength={24} defaultValue={search.text} autoComplete="off" placeholder="Start of the name, 2 letters or more" /></div>
        {realms && realms.length > 0 && (
          <div className="space-y-1">
            <label htmlFor="guild-realm" className="text-sm text-fg">Realm</label>
            <select id="guild-realm" name="realm" defaultValue={search.realm ? guildSegment(search.realm.realm) : ""} className="w-full min-h-11 rounded-control border border-edge bg-canvas px-3 text-fg sm:w-56">
              <option value="">Every realm</option>
              {/* A realm the address named that the list does not show (an older realm address) stays selected. */}
              {search.realm && !realms.some((r) => guildSegment(r.realm) === guildSegment(search.realm!.realm)) && (
                <option value={guildSegment(search.realm.realm)}>{realmLabel(search.realm.realm)}</option>
              )}
              {realms.map((r) => <option key={r.realm} value={guildSegment(r.realm)}>{`${realmLabel(r.realm)} (${number(r.guilds)})`}</option>)}
            </select>
          </div>
        )}
        <button type="submit" className="min-h-11 shrink-0 rounded-control border border-edge px-3 text-control text-fg hover:bg-panel">Find guild</button>
      </form>
      <Results search={search} />
      {!laddersOpen && <p className="text-cell text-fg-2">{LADDER_LINE}</p>}
      {boards}
      <div className="grid gap-4 md:grid-cols-2 lg:gap-6">
        <Card as="section" aria-labelledby="publish">
          <h3 id="publish" className="text-h2-sm text-fg">Publish your guild</h3>
          <p className="mt-2 text-cell text-fg-2">
            Officers can publish the roster, lockouts, attendance and loot from their own uploads. Two officer uploads
            have to agree before anything shows.
          </p>
          <p className="mt-3"><Link href="/tools/guild-board" className={link}>Open the guild board</Link></p>
        </Card>
        <Card as="section" aria-labelledby="families">
          <h3 id="families" className="text-h2-sm text-fg">Guild families</h3>
          <ul className="mt-2 space-y-1 text-cell">
            {FAMILIES.map((f) => <li key={f.slug}><Link href={`/guilds/${f.slug}`} className={link}>{f.name}</Link></li>)}
          </ul>
        </Card>
      </div>
      <p className="text-sm text-muted">
        <Link href="/methodology#guilds" className={link}>How guilds are counted</Link> · <Link href="/guilds/hide" className={link}>Hide a guild</Link>
      </p>
    </section>
  );
}
