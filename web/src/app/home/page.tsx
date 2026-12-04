import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import Landing from "../page";
import BuildsTable from "@/components/builds/BuildsTable";
import { className, describeBuilds } from "@/components/builds/describe";
import { publishedClassChanges } from "@/lib/talents/freshness-records";
import Avatar from "@/components/home/Avatar";
import CharacterSwitch from "@/components/home/CharacterSwitch";
import RaidBrief from "@/components/home/RaidBrief";
import StartHere from "@/components/start/StartHere";
import Greeting from "@/components/home/Greeting";
import GameIcon from "@/components/game/GameIcon";
import { BannerArt } from "@/components/game/PageBanner";
import Glint from "@/components/glint/Glint";
import { CLASS_TEXT } from "@/components/talents/TalentTreeView";
import { Badge, Banner, Card, GET_THE_ADDON, SectionHeading } from "@/components/ui";
import Coins from "@/components/ui/Coins";
import type { AccountShell, ShellCharacter } from "@/lib/account-shell-types";
import { loadAccountShell } from "@/lib/account-shell";
import { armoryCharacterPath, regionLabel } from "@/lib/armory";
import type { ArmoryCharacter } from "@/lib/armory-store";
import { ADD_FROM_COOKIE } from "@/lib/auth/device-accounts";
import { ownArmoryCharacters } from "@/lib/character-armory";
import { characterLinksOn } from "@/lib/character-links";
import { filterTimeline, loadTimeline, oneRowPerTitleDay, TYPE_LABEL, type ChangeEntry } from "@/lib/changes";
import { BANNER_MAP, loadingArt, loadSiteAssets, type SiteAssets } from "@/lib/game-assets";
import { ONYXIA_RAID_ID } from "@/lib/onyxia-attunement";
import { ownGold } from "@/lib/own-gold";
import { postPath } from "@kb/blue-pages";
import { HOME_REWRITE_HEADER, profilesOn } from "@/lib/profiles";
import { editPath, savedBuildsOn, type AccountBuilds } from "@/lib/saved-builds";
import { listOwn } from "@/lib/saved-builds-store";
import { utcDay } from "@/lib/time";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Home",
  alternates: { canonical: "/" },
  robots: { index: false, follow: false },
};

const railLink = "block truncate rounded-control px-2 py-1 text-cell text-fg-2 hover:bg-panel hover:text-fg";
const textLink = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

const savedCount = (n: number) => n === 0 ? "No saved builds" : n === 1 ? "1 saved build" : `${n} saved builds`;
const placeLine = (c: ShellCharacter) => [className(c.classSlug), c.realm].filter(Boolean).join(" · ");

/** When a linked character was last seen: its last login or the addon's last sighting, whichever is later. */
const seenAt = (c: ArmoryCharacter) => Math.max(Date.parse(c.lastLogin ?? "") || 0, Date.parse(c.addonSeen ?? "") || 0);
const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/**
 * The hero among the linked characters: the one named like the account's main character, else the one seen most
 * recently. Null without linked characters.
 */
function heroOf(linked: readonly ArmoryCharacter[], main: ShellCharacter | null): { hero: ArmoryCharacter; isMain: boolean } | null {
  const named = main ? linked.find((c) => sameName(c.name, main.name)) : undefined;
  if (named) return { hero: named, isMain: true };
  const recent = [...linked].sort((a, b) => seenAt(b) - seenAt(a))[0];
  return recent ? { hero: recent, isMain: false } : null;
}

/** The existing client icons make the class or race recognizable at a glance. */
function characterIcon(assets: SiteAssets | null, classSlug: string, linked?: ArmoryCharacter) {
  const race = linked && assets?.races.get(linked.race.toLowerCase());
  return (linked?.gender === "FEMALE" ? race?.female : race?.male) ?? assets?.classes.get(classSlug)?.icon;
}

function CharacterArt({ src, name, classSlug, size }: { src?: string | null; name: string; classSlug: string; size: number }) {
  return src ? <GameIcon src={src} size={size} rounded="control" /> : <Avatar name={name} classSlug={classSlug} size={size} />;
}

/** One compact alt: its game icon, name in its class colour and one line under it. */
function AltCard({ href, name, classSlug, line, icon }: { href: string; name: string; classSlug: string; line: string; icon?: string | null }) {
  return (
    <Link href={href} className="flex min-h-11 min-w-0 items-center gap-3 rounded-control border border-line px-3 py-2 hover:border-accent">
      <CharacterArt src={icon} name={name} classSlug={classSlug} size={36} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-cell font-semibold ${CLASS_TEXT[classSlug] ?? "text-fg"}`}>{name}</span>
        <span className="block truncate text-meta text-muted">{line}</span>
      </span>
    </Link>
  );
}

/** The linked hero's sheet summary from its armory row, and its gold only when the owner's own sync supplied it. */
function LinkedHero({ hero, isMain, gold, icon }: {
  hero: ArmoryCharacter; isMain: boolean; gold: Record<string, number> | undefined; icon?: string | null;
}) {
  const classSlug = hero.class.toLowerCase();
  const login = utcDay(hero.lastLogin);
  const acquired = gold?.["328"], most = gold?.["334"];
  const hasGold = acquired !== undefined || most !== undefined;
  return (
    <Card href={armoryCharacterPath(hero.region, hero.slug)} padding="none">
      <div className="flex min-w-0 flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:p-6">
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          <CharacterArt src={icon} name={hero.name} classSlug={classSlug} size={64} />
          <div className="min-w-0 space-y-0.5">
            <p className="flex flex-wrap items-center gap-x-2">
              <span className={`min-w-0 break-words text-lg font-semibold ${CLASS_TEXT[classSlug] ?? "text-fg"}`}>{hero.name} {hero.surname}</span>
              {isMain && <Badge tone="neutral">Main</Badge>}
            </p>
            <p className="text-meta text-fg-2">Level {hero.level} {hero.race} {hero.class}</p>
            <p className="text-meta text-muted">{hero.faction} · {regionLabel(hero.region)} {hero.ruleset}</p>
            {login && <p className="text-meta text-muted">Last login {login}</p>}
          </div>
        </div>
        {(hero.itemLevel !== null || hasGold) && (
          <div className="shrink-0 space-y-1 border-t border-line pt-3 sm:max-w-[55%] sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
            <dl className="flex flex-wrap gap-x-4 gap-y-2">
              {hero.itemLevel !== null && <div><dt className="text-meta text-muted">Item level</dt><dd className="font-mono text-lg text-fg">{hero.itemLevel}</dd></div>}
              {acquired !== undefined && <div><dt className="text-meta text-muted">Total gold acquired</dt><dd className="text-lg text-fg"><Coins copper={acquired} /></dd></div>}
              {most !== undefined && <div><dt className="text-meta text-muted">Most gold ever owned</dt><dd className="text-lg text-fg"><Coins copper={most} /></dd></div>}
            </dl>
            {hasGold && <p className="text-meta text-muted">Only you see your gold.</p>}
          </div>
        )}
      </div>
    </Card>
  );
}

/**
 * Characters first. With linked characters (the armory rows the account's links are associated with), the hero is the
 * main or the most recently seen one, with its sheet summary; the other linked characters and the added characters no
 * link covers are the alts. Without them, the main added character's card leads as before. With no character at all,
 * one card: install the addon and connect the Desktop App. Completion % is not shown: completion is read per install,
 * not per character.
 */
function YourCharacters({ shell, characters, builds, linked, gold, assets }: {
  shell: AccountShell; characters: ShellCharacter[]; builds: AccountBuilds["builds"]; linked: ArmoryCharacter[];
  gold: Map<string, Record<string, number>> | null; assets: SiteAssets | null;
}) {
  if (characters.length === 0 && linked.length === 0) {
    return (
      <Card as="section" aria-labelledby="your-characters" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="min-w-0 space-y-3">
          <SectionHeading id="your-characters">Bring in your characters</SectionHeading>
          <p className="text-cell text-fg-2">Install the Everloot addon and connect the Desktop App to see your characters here as you play.</p>
          <Link href={GET_THE_ADDON.href} className="btn btn-primary min-h-11 px-4 text-sm">Install addon + Connect</Link>
          <p className="text-meta text-muted">
            Already installed? <Link href="/desktop/connect" className={textLink}>Connect the Desktop App</Link>, or <Link href="/me" className={textLink}>add a character by name</Link>.
          </p>
        </div>
        <Glint size={104} still className="hidden shrink-0 sm:block" />
      </Card>
    );
  }
  const main = characters.find((c) => c.id === shell.mainCharacterId) ?? null;
  const linkedHero = heroOf(linked, main);
  const first = linkedHero ? null : main ?? characters[0];
  const count = (id: string) => builds.filter((b) => b.characterId === id).length;
  const linkedAlts = linked.filter((c) => c !== linkedHero?.hero);
  const addedAlts = characters.filter((c) => c.id !== first?.id && !linked.some((l) => sameName(l.name, c.name)));
  return (
    <section aria-labelledby="your-characters" className="space-y-2">
      <SectionHeading id="your-characters" action={<Link href="/me" className={`text-meta ${textLink}`}>Manage characters</Link>}>Your characters</SectionHeading>
      {linkedHero && <LinkedHero hero={linkedHero.hero} isMain={linkedHero.isMain}
        icon={characterIcon(assets, linkedHero.hero.class.toLowerCase(), linkedHero.hero)}
        gold={gold?.get(armoryCharacterPath(linkedHero.hero.region, linkedHero.hero.slug))} />}
      {first && <Card href={`/me/characters/${first.id}`} padding="none">
        <div className="flex min-w-0 items-center gap-4 p-4 sm:p-6">
          <CharacterArt name={first.name} classSlug={first.classSlug} src={characterIcon(assets, first.classSlug)} size={64} />
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-2">
              <span className={`truncate text-lg font-semibold ${CLASS_TEXT[first.classSlug] ?? "text-fg"}`}>{first.name}</span>
              {main && <Badge tone="neutral">Main</Badge>}
            </p>
            <p className="truncate text-meta text-fg-2">{placeLine(first)}</p>
            <p className="text-meta text-muted">{savedCount(count(first.id))}</p>
          </div>
        </div>
      </Card>}
      {linkedAlts.length + addedAlts.length > 0 && (
        <ul aria-label="Alts" className="grid gap-2 sm:grid-cols-2">
          {linkedAlts.map((c) => (
            <li key={`${c.region}/${c.slug}`} className="min-w-0">
              <AltCard href={armoryCharacterPath(c.region, c.slug)} name={c.name} classSlug={c.class.toLowerCase()}
                icon={characterIcon(assets, c.class.toLowerCase(), c)} line={`Level ${c.level} ${c.class}`} />
            </li>
          ))}
          {addedAlts.map((c) => (
            <li key={c.id} className="min-w-0"><AltCard href={`/me/characters/${c.id}`} name={c.name} classSlug={c.classSlug} line={placeLine(c)} icon={characterIcon(assets, c.classSlug)} /></li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The Forever blue posts Everloot has read since the hero's last login, newest first; nothing without a login. */
function SinceLastPlayed({ login, posts }: { login: string; posts: ChangeEntry[] }) {
  if (posts.length === 0) return null;
  return (
    <section aria-labelledby="since-last-played" className="space-y-1">
      <h2 id="since-last-played" className="text-cell font-semibold text-fg">Since you last played</h2>
      <p className="text-meta text-muted">New blue posts since your last login on <time dateTime={login}>{utcDay(login)}</time>.</p>
      <ul>
        {posts.map((e) => (
          <li key={e.id} className="border-b border-line py-1.5">
            {postPath(e)
              ? <Link href={postPath(e)!} className="text-cell text-blue-post [overflow-wrap:anywhere] hover:underline underline-offset-4">{e.title}</Link>
              : <Link href="/changes" className="text-cell text-fg [overflow-wrap:anywhere] hover:text-accent">{e.title}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The signed-in home. Visitors never see this route: the middleware rewrites `/` here only when a session cookie
 * is present, and `/` stays the cached landing page. A cookie with no session behind it gets the landing too.
 */
export default async function SignedInHome({ searchParams }: { searchParams?: Promise<{ added?: string | string[] }> }) {
  if (!profilesOn()) notFound();
  const buildsEnabled = savedBuildsOn();
  let loaded: { shell: AccountShell | null; saved: AccountBuilds };
  try {
    const found = await loadAccountShell();
    loaded = { shell: found, saved: found && buildsEnabled ? await listOwn(found.userId) : { characters: [], builds: [] } };
  } catch {
    // Storage trouble: `/` still answers with the landing page.
    return <Landing />;
  }
  const { shell, saved } = loaded;
  if (!shell) {
    if ((await headers()).get(HOME_REWRITE_HEADER)) return <Landing />;
    redirect("/");
  }

  const active = buildsEnabled ? shell.characters.find((c) => c.id === shell.activeCharacterId) ?? null : null;
  const main = shell.characters.find((c) => c.id === shell.mainCharacterId) ?? null;
  const activeBuilds = active ? saved.builds.filter((b) => b.characterId === active.id) : [];
  // The account's linked characters and their synced gold are read only when links are on.
  const [facts, timeline, assets, [linked, gold]] = await Promise.all([
    describeBuilds(activeBuilds, publishedClassChanges), loadTimeline(), loadSiteAssets(),
    characterLinksOn() ? Promise.all([ownArmoryCharacters(shell.userId), ownGold(shell.userId)]) : [null, null] as const,
  ]);
  const forever = filterTimeline(timeline, "all", "forever");
  // Two posts under one title on one day are one line, as on the landing page.
  const latest = oneRowPerTitleDay(forever, 5).map((r) => r.entry);
  const ownLinked = linked ?? [];
  const hero = heroOf(ownLinked, buildsEnabled ? main : null)?.hero ?? null;
  const login = hero?.lastLogin && Number.isFinite(Date.parse(hero.lastLogin)) ? hero.lastLogin : null;
  const sincePosts = login ? oneRowPerTitleDay(forever.filter((e) => e.type === "post" && Date.parse(e.at) > Date.parse(login)), 5).map((r) => r.entry) : [];
  // Back from "Add another account" through Battle.net as an account that was already here: Battle.net kept the
  // earlier login and signed it in again.
  const sameAccount = (await searchParams)?.added === "bnet"
    && ((await cookies()).get(ADD_FROM_COOKIE)?.value ?? "").split(",").includes(shell.userId);
  const panorama = loadingArt(assets, BANNER_MAP.changes);
  const raid = loadingArt(assets, ONYXIA_RAID_ID);
  const icons = {
    talents: characterIcon(assets, active?.classSlug ?? "warrior"),
    professions: assets?.professions.get("cooking")?.icon,
    map: assets?.poi.get("flight"),
    dungeons: loadingArt(assets, 36)?.small?.url,
    addon: "/icon-64.png",
  };

  return (
    <div data-account-home className="space-y-8">
      <section aria-label="Your account">
        <Banner short image={panorama && <BannerArt art={panorama} eager position="62% 47%" sizes="(min-width: 1024px) 100vw, 780px" />}
          aside={buildsEnabled && active && (
            <div className="flex min-w-0 items-center gap-3 rounded-card border border-line bg-panel px-3 py-2.5">
              <CharacterArt src={characterIcon(assets, active.classSlug)} name={active.name} classSlug={active.classSlug} size={40} />
              <p className="min-w-0 flex-1 text-cell">
                <span className="block text-meta text-muted">Playing</span>
                <span className={`block truncate font-semibold ${CLASS_TEXT[active.classSlug] ?? "text-fg"}`}>{active.name}</span>
              </p>
              <CharacterSwitch characters={shell.characters} activeId={active.id} />
            </div>
          )}>
          <div className="max-w-2xl space-y-4 pt-2">
            <div className="flex w-fit min-w-0 max-w-full items-center gap-3 rounded-card bg-canvas/80 px-3 py-2 sm:gap-4">
              <Avatar name={shell.displayName} classSlug={main?.classSlug ?? null} size={48} />
              <div className="min-w-0">
                <Greeting name={shell.displayName} />
                <div className="flex flex-wrap items-baseline gap-x-3 text-meta text-fg-2">
                  {shell.handle ? <span className="min-w-0 break-words">@{shell.handle}</span>
                    : <Link href="/settings" className={textLink}>Choose a handle</Link>}
                  {shell.status && <span className="min-w-0 break-words">{shell.status.emoji} {shell.status.text}</span>}
                </div>
              </div>
            </div>
            <form action="/chat" method="get" role="search" aria-label="Ask anything" className="flex gap-2">
              <label htmlFor="ask" className="sr-only">Ask anything</label>
              <input id="ask" name="q" required maxLength={500} autoComplete="off"
                placeholder="Ask about WoW: Forever"
                className="min-h-11 w-full min-w-0 rounded-control border border-edge bg-canvas px-3 py-2 text-base text-fg placeholder:text-muted focus:border-accent" />
              {active && <input type="hidden" name="character" value={active.id} />}
              <button type="submit" className="btn btn-primary min-h-11 shrink-0 px-4 text-sm">Ask</button>
            </form>
          </div>
        </Banner>
      </section>
      {sameAccount && (
        <p role="status" className="rounded-control border border-line bg-panel px-3 py-2 text-cell text-fg-2">
          You&apos;re already signed in as {shell.displayName}. To add a different Battle.net account, sign out at battle.net first, then try again.
        </p>
      )}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)] lg:grid-rows-[auto_1fr]">
        <section aria-label="Start" className="min-w-0 space-y-6">
          {(buildsEnabled || ownLinked.length > 0) && (
            <YourCharacters shell={shell} characters={buildsEnabled ? shell.characters : []} builds={saved.builds} linked={ownLinked} gold={gold} assets={assets} />
          )}
          {login && <SinceLastPlayed login={login} posts={sincePosts} />}
          {active && (activeBuilds.length > 0 ? (
            <section aria-labelledby="active-builds" className="space-y-2">
              <SectionHeading id="active-builds">Builds for <span className={CLASS_TEXT[active.classSlug] ?? ""}>{active.name}</span></SectionHeading>
              <BuildsTable builds={activeBuilds} facts={facts} caption={`Builds for ${active.name}`} onCharacterPage />
            </section>
          ) : (
            <p><Link href={`/tools/talents/${active.classSlug}`} className="btn min-h-11 px-4 text-sm">Plan a build for {active.name}</Link></p>
          ))}
          <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
            <Link href="/upload" className="btn min-h-9 px-3 text-sm">Upload addon data</Link>
            {ownLinked.length > 0 && <Link href="/tools/gold-ledger" className="btn min-h-9 px-3 text-sm">Gold Ledger</Link>}
          </nav>
        </section>

        <aside aria-label="Latest from Forever" className="min-w-0 space-y-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <RaidBrief art={raid} />
          {latest.length > 0 && <Card as="section" aria-labelledby="latest" padding="sm">
            <SectionHeading id="latest" size="data" action={<Link href="/changes" className={textLink}>All changes</Link>}>Latest from Forever</SectionHeading>
            <ol className="divide-y divide-line">
              {latest.map((e) => (
                <li key={e.id} className="py-2">
                  <p className="text-meta text-muted">{TYPE_LABEL[e.type]} · <time dateTime={e.at}>{e.at.slice(0, 10)}</time></p>
                  {postPath(e)
                    ? <Link href={postPath(e)!} className="text-cell text-blue-post [overflow-wrap:anywhere] hover:underline underline-offset-4">{e.title}</Link>
                    : <Link href="/changes" className="text-cell text-fg [overflow-wrap:anywhere] hover:text-accent">{e.title}</Link>}
                </li>
              ))}
            </ol>
          </Card>}
          {buildsEnabled && saved.builds.length > 0 && <Card as="section" aria-labelledby="recent-builds" padding="sm">
            <SectionHeading id="recent-builds" size="data">Recent builds</SectionHeading>
            <ul>
              {saved.builds.slice(0, 5).map((b) => (
                <li key={b.id}><a href={editPath(b)} className={railLink}>{b.name}</a></li>
              ))}
            </ul>
          </Card>}
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-2"><StartHere compact icons={icons} /></div>
      </div>
    </div>
  );
}
