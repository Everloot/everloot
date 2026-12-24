import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import { armoryGuildPath, armoryOn } from "@/lib/armory";
import { GUILD_HOME, guildSubmitHref } from "@/lib/armory-guilds";
import { armoryKeyOf, resolveAddonGuild } from "@/lib/guild-merge";
import { trailFor } from "@/lib/breadcrumbs";
import { Card, Container, PageHeader } from "@/components/ui";
import { dataAgeLabel } from "@/lib/data-age";
import { factionLabel, guildPath, guildSegment, guildsOn, hideGuildPath, loadGuildPage } from "@/lib/guilds";
import { realmInTitle, realmLabel } from "@/lib/realms";
import { pageMetadata } from "@/lib/seo";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import AddonSections from "../../addon-sections";
import { decodeSlug, guildRobots, link, memberCountLine } from "../../parts";

/**
 * An addon guild's address. The one guild page is the armory's (docs/design/specs/2026-12-03-guilds-one-home.md):
 * when the armory has read this guild, and no addon guild on another realm matches it too, the address redirects
 * there for good. A guild only the addon knows gets the same page shell here: its name and realm, "Not read from
 * Blizzard yet", and the addon's sections. An older address (guildSlug, accents dropped) that names one guild
 * redirects to the guild's lossless one (guildSegment). A hide on the guild's identity is a 404.
 */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string; guild: string }> };

export async function generateMetadata(props: Params): Promise<Metadata> {
  if (!guildsOn()) return {};
  const { slug, guild } = await props.params;
  const [realm, name] = [decodeSlug(slug), decodeSlug(guild)];
  const loaded = realm === null || name === null ? null : await loadGuildPage(realm, name);
  if (!loaded || loaded === "unreachable") return { robots: { index: false, follow: false } };
  const { summary } = loaded.page;
  return {
    ...pageMetadata({
      title: `${summary.guildName} – WoW Forever Guild on ${realmInTitle(realmLabel(summary.realm))}`,
      description: `${summary.guildName} on ${realmLabel(summary.realm)}: the characters Everloot's addon saw in the guild and the kills its members reported. Not read from Blizzard yet.`,
      path: guildPath(summary.realm, summary.guildName),
    }),
    robots: guildRobots(),
  };
}

export default async function GuildPage(props: Params) {
  if (!guildsOn()) notFound();
  const { slug, guild } = await props.params;
  const [realm, name] = [decodeSlug(slug), decodeSlug(guild)];
  if (realm === null || name === null) notFound();
  const loaded = await loadGuildPage(realm, name);
  if (loaded === null) notFound();
  if (loaded === "unreachable") {
    return (
      <Container width="data">
        <article className="space-y-6">
          <PageHeader title="Guild" />
          <Card><p className="text-fg-2">{STORAGE_UNREACHABLE}</p></Card>
        </article>
      </Container>
    );
  }
  const { summary } = loaded.page;
  const { hidden, armory } = await resolveAddonGuild(summary.realm, summary.guildName);
  if (hidden) notFound();
  if (armory) permanentRedirect(armoryGuildPath(armory.region, armory.slug));
  if (realm.normalize("NFC").toLowerCase() !== guildSegment(summary.realm) || name.normalize("NFC").toLowerCase() !== guildSegment(summary.guildName)) {
    permanentRedirect(guildPath(summary.realm, summary.guildName));
  }
  const faction = factionLabel(summary.faction);
  const memberCount = memberCountLine(loaded.board, loaded.members.length);
  const key = armoryOn() ? armoryKeyOf(summary.realm, summary.guildName) : null;
  const path = guildPath(summary.realm, summary.guildName);

  return (
    <Container width="data">
      <article className="space-y-8">
        <PageHeader
          trail={[...trailFor("/rankings")!, { name: summary.guildName, path }]}
          title={summary.guildName}
          lede={`${faction ? `${faction} guild` : "Guild"} on ${realmLabel(summary.realm)}`}
          meta={
            <>
              <span data-blizzard-state>Not read from Blizzard yet</span>
              {memberCount && <span>{memberCount}</span>}
              <span>{dataAgeLabel(loaded.dataAsOf)}</span>
            </>
          }
        />
        {key && (
          <p className="text-sm text-fg-2">
            Blizzard&apos;s roster and progression show here once the armory reads this guild. <Link href={guildSubmitHref({ region: key.region, name: summary.guildName })} className={link}>Ask for a read</Link>
          </p>
        )}
        <AddonSections addon={loaded} />
        <p className="text-sm text-muted">
          <Link href={hideGuildPath(summary.realm, summary.guildName)} className={link}>Hide this guild</Link> · <Link href="/methodology#guilds" className={link}>How guilds are counted</Link> · <Link href={GUILD_HOME} className={link}>Find another guild</Link>
        </p>
      </article>
    </Container>
  );
}
