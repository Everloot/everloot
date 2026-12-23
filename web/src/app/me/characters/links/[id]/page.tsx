import type { Metadata } from "next";
import { equipmentConditionSlotNames } from "@everloot/protocol/private-sync";
import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { trailFor } from "@/lib/breadcrumbs";
import ShowcaseSections, { ShowcaseHeader } from "@/components/showcase/ShowcaseSections";
import { OwnerInventory } from "@/components/character/OwnerInventory";
import { InventoryConsent } from "@/components/character/InventoryConsent";
import { CombatHistoryPanel } from "@/components/character/CombatHistoryPanel";
import { Card, Container, Disclosure, PageHeader, SectionHeading } from "@/components/ui";
import { signInPath } from "@/lib/auth/return-to";
import { withFacts } from "@/lib/character-facts";
import { inventoryOn } from "@/lib/character-inventory-store";
import { combatHistoryOn, loadOwnerCombatHistory } from "@/lib/character-combat-history-store";
import { buildShowcase, characterPath, FOOTER_LINE, SECTION_TITLES, type SectionKey } from "@/lib/character-showcase";
import { privateSyncOn, SYNC_CATEGORIES, type SyncCategory } from "@/lib/private-sync";
import { type OwnCategory, type OwnSyncedLink } from "@/lib/private-sync-store";
import { validId } from "@/lib/saved-builds";
import { getUser } from "@/lib/supabase/server";
import { shownCharacter, type CharacterArmory } from "@/lib/character-armory";
import { ownerEquipmentCondition, ownerRaidCapture, readOwnerCharacterSources, scoreOwnerProgress } from "@/lib/owner-character-details";
import { loadItemTips, loadSiteAssets } from "@/lib/game-assets";
import { ArmoryPart } from "@/app/characters/armory-part";
import { CharacterAttunements } from "@/app/armory/[region]/[slug]/attunements-panel";
import { ProfileDetailsView, readTimes } from "@/app/armory/profile";
import { ArmoryCredit, newest } from "@/app/armory/parts";
import { bossEntries, bossHref } from "@/lib/bosses";
import { GATHERING_GUIDE_SLUGS } from "@/lib/gathering-guide";
import { professionByName, professionHref } from "@/lib/professions";
import { unnamed } from "@/lib/unnamed";

/**
 * /me/characters/links/<id>: the signed-in preview of one of the account's linked characters, with everything it
 * synced, switched on for the public page or not (showcase plan S5), and Blizzard's data for the armory character
 * it is associated with. Only the account that holds the link sees it;
 * any other id is a 404. Read on every request, never cached and never indexed. 404 until EVERLOOT_PRIVATE_SYNC=1.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Character details and progression", robots: { index: false, follow: false } };

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
/** The section each category fills on the page. */
const SECTION: Record<Exclude<SyncCategory, "equipment_condition">, SectionKey> = { raids: "raids", achievements: "collections", gold: "gold" };

type Params = { params: Promise<{ id: string }> };
type Sources = NonNullable<Awaited<ReturnType<typeof readOwnerCharacterSources>>>;

function Settings({ link: l, categories }: { link: OwnSyncedLink; categories: OwnCategory[] }) {
  const by = new Map(categories.map((c) => [c.category, c]));
  return (
    <section aria-labelledby="sync-settings" className="space-y-2">
      <SectionHeading id="sync-settings">Sync and public sections</SectionHeading>
      <Card>
        <ul className="space-y-1 text-sm">
          {SYNC_CATEGORIES.map((category) => {
            const c = by.get(category);
            const sync = c?.consented === true;
            const shown = l.shown[category];
            return (
              <li key={category} data-category={category} data-sync={sync ? "on" : "off"} data-public={shown ? "on" : "off"}
                className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line py-1">
                <span className="text-fg">{category === "equipment_condition" ? "Equipment condition" : SECTION_TITLES[SECTION[category]]}{category === "achievements" ? " (titles)" : ""}</span>
                <span className="text-fg-2">
                  Sync {sync ? "on" : "off"} · {category === "equipment_condition" ? "Private" : <>Public {shown && l.pagePublic ? "on" : shown ? "on once the page is public" : "off"}</>}
                  {c?.fact ? <> · Captured <span className="font-mono">{c.fact.capturedAt.slice(0, 10)}</span></> : null}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

function BlizzardProgression({ armory, forever }: { armory: CharacterArmory; forever: boolean }) {
  const character = shownCharacter(armory.character, {
    ...armory.shown, gear: false, stats: false, talents: false, professions: false, pvp: false,
  });
  const details = character.details;
  const { activeQuests, mounts } = armory.character.details ?? {};
  if (!forever && !details?.achievements && !details?.reputations && !details?.quests && !details?.playHistory && !activeQuests && !mounts) return null;
  const reads = [
    ["Achievements", details?.achievements?.asOf],
    ["Reputations", details?.reputations?.asOf],
    ["Quests", details?.quests?.asOf],
    ["Play history", details?.playHistory?.asOf],
  ];
  return <div className="space-y-4">
    <ArmoryCredit at={newest(readTimes(character))} />
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-2" aria-label="Progression read times from Blizzard">
      {reads.map(([label, at]) => <li key={label}>
        {label} {at ? <time dateTime={at}>{at.slice(0, 10)}</time> : "unavailable"}
      </li>)}
    </ul>
    <ProfileDetailsView character={character} />
    {armory.ownerProgressVerified === false
      ? <p className="text-sm text-fg-2">Reconnect the Armory profile in Settings to see active quests and collected mounts.</p>
      : <>
        <BlizzardProgressList title="Active quests" item="Quest" snapshot={activeQuests} />
        <BlizzardProgressList title="Collected mounts" item="Mount" snapshot={mounts} />
      </>}
    {forever && <Disclosure summary="Attunements" wide>
      <CharacterAttunements character={character} />
    </Disclosure>}
  </div>;
}

function BlizzardProgressList({ title, item, snapshot }: {
  title: string;
  item: string;
  snapshot: { asOf: string; rows: { id: number; name?: string }[]; partial?: true } | undefined;
}) {
  return <Disclosure summary={snapshot ? `${title} (${snapshot.rows.length}${snapshot.partial ? "+" : ""})` : title} wide>
    {snapshot ? <div className="space-y-2 text-sm">
      <p className="text-fg-2">From Blizzard · <time dateTime={snapshot.asOf}>{snapshot.asOf.slice(0, 10)}</time>{snapshot.partial && " · Partial list"}</p>
      {snapshot.rows.length ? <ul className="space-y-1">
        {snapshot.rows.map(({ id, name }) => <li key={id}>{name ?? `${item} ${id}`}</li>)}
      </ul> : <p>None reported in this capture.</p>}
    </div> : <p className="text-sm text-fg-2">Unavailable from Blizzard.</p>}
  </Disclosure>;
}

function BossHistory({ capture }: { capture: NonNullable<Sources["bossKills"]> }) {
  const byId = new Map(bossEntries().map((entry) => [entry.id, entry.name]));
  const recent = [...capture.kills].sort((a, b) => Date.parse(b.lastKillAt) - Date.parse(a.lastKillAt)).slice(0, 10);
  return <section aria-labelledby="owner-boss-history" className="space-y-2">
    <SectionHeading id="owner-boss-history">Recent boss kills</SectionHeading>
    <p className="text-sm text-fg-2">From your addon, captured <time dateTime={capture.capturedAt}>{capture.capturedAt.slice(0, 10)}</time>.</p>
    {recent.length ? <ul className="divide-y divide-line">
      {recent.map((kill) => {
        const name = byId.get(kill.encounterId);
        return <li key={`${kill.instanceMapId}:${kill.encounterId}:${kill.difficulty}`} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm">
          {name ? <Link href={bossHref(kill.encounterId, name)} className={link}>{name}</Link> : <span>Encounter {kill.encounterId}</span>}
          <span className="text-fg-2">{kill.killCount} {kill.killCount === 1 ? "kill" : "kills"} · Last on <time dateTime={kill.lastKillAt}>{kill.lastKillAt.slice(0, 10)}</time></span>
        </li>;
      })}
    </ul> : <p className="text-sm text-fg-2">No boss kills in this capture.</p>}
  </section>;
}

function ProgressScores({ score }: { score: ReturnType<typeof scoreOwnerProgress> }) {
  const { dungeons, quests, lockouts } = score;
  return <section aria-labelledby="progress-scores" className="space-y-2">
    <SectionHeading id="progress-scores">Your progression scores</SectionHeading>
    <p className="text-sm text-fg-2">Private checklist scores based on the evidence below.</p>
    <Card>
      <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="font-medium text-fg">Dungeon progression</dt>
          <dd className="text-sm text-fg-2">{dungeons ? <>
            {dungeons.score}% · {dungeons.bossesDefeated} of {dungeons.bossesTracked} tracked bosses defeated
            <br />{dungeons.completed} of {dungeons.total} tracked dungeons cleared
            <br />Addon history · <time dateTime={dungeons.capturedAt}>{dungeons.capturedAt.slice(0, 10)}</time>
          </> : "No linked boss history available."}</dd>
        </div>
        <div>
          <dt className="font-medium text-fg">Quest progression</dt>
          <dd className="text-sm text-fg-2">{quests ? <>
            {quests.score === null ? (quests.partial ? "Partial quest history" : "No tracked quest score") : `${quests.score}%`}
            {" · "}{quests.completed} of {quests.total} tracked attunement steps
            <br />{quests.reportedCompleted} {quests.partial ? "or more " : ""}completed quest IDs from Blizzard · <time dateTime={quests.capturedAt}>{quests.capturedAt.slice(0, 10)}</time>
          </> : "No Blizzard quest history available."}</dd>
        </div>
        <div>
          <dt className="font-medium text-fg">Lockout readiness</dt>
          <dd className="text-sm text-fg-2">{lockouts ? <>
            {lockouts.active} active {lockouts.active === 1 ? "lockout" : "lockouts"} · {lockouts.encountersRemaining} {lockouts.encountersRemaining === 1 ? "encounter" : "encounters"} remaining
            {lockouts.nextResetAt && <> · Next reset <time dateTime={lockouts.nextResetAt}>{lockouts.nextResetAt.slice(0, 16).replace("T", " ")} UTC</time></>}
          </> : "No synced lockout snapshot available."}</dd>
        </div>
        <div>
          <dt className="font-medium text-fg">Encounter performance</dt>
          <dd className="text-sm text-fg-2">Comparable encounter results are unavailable.</dd>
        </div>
      </dl>
      {dungeons && <details className="mt-4 space-y-2 text-sm">
        <summary className="cursor-pointer font-medium">Tracked dungeon checklists</summary>
        <ul className="space-y-2">
          {dungeons.instances.map(({ id, name, killed, total, bosses }) => <li key={id}>
            <details>
              <summary className="cursor-pointer">{name} · {killed}/{total} bosses</summary>
              <ul className="ml-4 text-fg-2">
                {bosses.map((boss) => <li key={boss.id}>{boss.name} · {boss.recordedDefeat ? "Defeated" : "No linked kill recorded"}</li>)}
              </ul>
            </details>
          </li>)}
        </ul>
      </details>}
    </Card>
  </section>;
}

function EquipmentCondition({ capture, armory }: { capture: ReturnType<typeof ownerEquipmentCondition>; armory: CharacterArmory | null }) {
  const names = new Map(armory?.character.equipment.map(({ itemId, name }) => [itemId, name]));
  return <Disclosure summary="Equipment condition" wide>
    {capture ? <div className="space-y-2 text-sm">
      <p className="text-fg-2">From your addon · <time dateTime={capture.capturedAt}>{capture.capturedAt.slice(0, 16).replace("T", " ")} UTC</time></p>
      <ul className="divide-y divide-line">{capture.slots.map(({ slot, itemId, current, maximum }) =>
        <li key={slot} className="grid gap-x-3 py-1 sm:grid-cols-3">
          <span>{equipmentConditionSlotNames[slot]}</span>
          <span>{itemId === undefined ? "Empty" : names.get(itemId) ?? unnamed("item", itemId)}</span>
          {itemId !== undefined && <span className="text-fg-2">{current === undefined ? "Durability unavailable" : `${current}/${maximum} durability`}</span>}
        </li>,
      )}</ul>
    </div> : <p className="text-sm text-fg-2">No synced condition available. Enable Equipment condition sync in Settings, then log out of the character with Desktop connected.</p>}
  </Disclosure>;
}

function CurrentLockouts({ capture }: { capture: ReturnType<typeof ownerRaidCapture> }) {
  return <section aria-labelledby="current-lockouts" data-section="raids" data-state={capture ? "shown" : "empty"} className="space-y-2">
    <SectionHeading id="current-lockouts">Current lockouts</SectionHeading>
    {capture ? <>
      <p className="text-sm text-fg-2">From your addon · <time dateTime={capture.capturedAt}>{capture.capturedAt.slice(0, 10)}</time></p>
      {capture.rows.length ? <ul className="space-y-2">{capture.rows.map((row) =>
        <li key={JSON.stringify([row.instanceId ?? row.instance, row.difficultyId ?? row.difficulty])}>
          <Disclosure summary={`${row.instance} · ${row.killed}/${row.total} encounters defeated`} wide>
            <div className="space-y-2 text-sm">
              <p>{row.difficulty && `${row.difficulty} · `}Resets <time dateTime={row.resetAt}>{row.resetAt.slice(0, 16).replace("T", " ")} UTC</time></p>
              {row.bosses ? <ul className="space-y-1">{row.bosses.map((boss, index) =>
                <li key={index}>{boss.name} · {boss.killed ? "Defeated" : "Remaining"}</li>,
              )}</ul> : <p className="text-fg-2">Individual encounters were unavailable in this capture.</p>}
            </div>
          </Disclosure>
        </li>,
      )}</ul> : <p className="text-sm text-fg-2">No active saved instances.</p>}
    </> : <p className="text-sm text-fg-2">No synced lockout snapshot available.</p>}
  </section>;
}

export default async function LinkPreviewPage({ params }: Params) {
  if (!privateSyncOn()) notFound();
  const { id } = await params;
  if (!validId(id)) notFound();
  const user = await getUser();
  if (!user) redirect(signInPath(`/me/characters/links/${id}`));
  let sources: Sources | null;
  try {
    sources = await readOwnerCharacterSources(user.id, id);
  } catch {
    return (
      <Container width="reading">
        <PageHeader trail={trailFor("/settings")!.slice(0, 1)} title="Character preview" />
        <p role="alert" className="text-fg-2">Your character is unavailable right now. Try again in a minute.</p>
      </Container>
    );
  }
  if (!sources) notFound();
  const { link: c, armory, categories, sections, bossKills } = sources;
  const historyEnabled = combatHistoryOn();
  const history = historyEnabled && c.status === "linked" ? await loadOwnerCombatHistory(user.id, id).catch(() => null) : null;
  const now = new Date();
  const path = characterPath(c.ruleset, c.realm, c.name);
  const showcase = buildShowcase(withFacts({
    sample: false, path, name: c.name, level: c.level, race: c.race, class: c.class, faction: c.faction, realm: c.realm, title: null, guild: null,
    lastUpload: new Date(c.lastUploadAt).toISOString().slice(0, 10),
    gear: { state: "empty" }, stats: { state: "unsupported" }, talents: { state: "empty" }, pvp: { state: "empty" }, professions: { state: "empty" }, reputations: { state: "empty" },
    raids: { state: "empty" }, collections: { state: "empty" }, gold: { state: "empty" },
  }, sections), now);
  const tips = armory
    ? await loadSiteAssets().then((assets) => loadItemTips(assets, armory.character.equipment.map((item) => item.itemId))).catch(() => new Map())
    : new Map();
  return (
    <Container width="reading">
      <article className="space-y-8">
        <ShowcaseHeader showcase={showcase} trail={[...trailFor("/settings")!, { name: c.name, path: `/me/characters/links/${id}` }]} />
        <Card className="space-y-2 text-sm text-fg-2">
          <p>
            Only you see this preview. It shows everything synced for this character. The public page,{" "}
            <Link href={path} className={link}>{path}</Link>, shows only the sections you switch on, and only while the page itself is on.
          </p>
          {c.status === "frozen" && (
            <p role="status">
              This character is frozen because another account also linked it. Its synced details and progression are hidden while we review the claim.
            </p>
          )}
        </Card>
        {c.status === "frozen" && inventoryOn() && <InventoryConsent linkId={id} granted />}
        {c.status === "frozen" && historyEnabled && <section aria-labelledby="combat-history" className="space-y-3">
          <SectionHeading id="combat-history">Combat Log</SectionHeading>
          <Card><CombatHistoryPanel linkId={id} frozen initial={{ enabled: false, revision: 1, acceptAfter: null, entries: [], next: null }} /></Card>
        </section>}
        {c.status === "linked" && <>
          <nav aria-label="Character sections" className="flex flex-wrap gap-x-5 text-sm">
            <a href="#details" className={link}>Details</a>
            <a href="#progression" className={link}>Progression</a>
            {historyEnabled && <a href="#combat-history" className={link}>Combat Log</a>}
            <a href="#sync-settings" className={link}>Sync and public sections</a>
          </nav>
          <section aria-labelledby="details" className="space-y-8">
            <SectionHeading id="details">Details</SectionHeading>
            {armory ? <ArmoryPart armory={{ ...armory, shown: { ...armory.shown, collections: false, reputations: false, history: false } }} tips={tips} planLink={c.ruleset.toLowerCase() === "forever" ? (name) => {
              const profession = professionByName(name);
              if (profession && !GATHERING_GUIDE_SLUGS.has(profession.slug)) return `${professionHref(profession.slug)}?character=${id}`;
            } : undefined} /> : <p className="text-sm text-fg-2">Armory details unavailable for this character.</p>}
            <EquipmentCondition capture={ownerEquipmentCondition(categories)} armory={armory} />
            <ShowcaseSections showcase={{ ...showcase, sections: showcase.sections.filter((x) => x.key === "gold") }} preview />
            <OwnerInventory linkId={id} />
          </section>
          <section aria-labelledby="progression" className="space-y-8" data-part="preview">
            <SectionHeading id="progression">Progression</SectionHeading>
            {c.ruleset.toLowerCase() === "forever" && <ProgressScores score={scoreOwnerProgress(sources, now)} />}
            <CurrentLockouts capture={ownerRaidCapture(categories, now)} />
            <ShowcaseSections showcase={{ ...showcase, sections: showcase.sections.filter((x) => x.key === "collections") }} preview />
            {bossKills && <BossHistory capture={bossKills} />}
            {armory ? <BlizzardProgression armory={armory} forever={c.ruleset.toLowerCase() === "forever"} /> : <p className="text-sm text-fg-2">Armory quest and achievement progress unavailable.</p>}
            <p className="text-sm text-fg-2">{FOOTER_LINE}</p>
          </section>
          {historyEnabled && <section aria-labelledby="combat-history" className="space-y-3">
            <SectionHeading id="combat-history">Combat Log</SectionHeading>
            <Card>{history ? <CombatHistoryPanel linkId={id} initial={history} /> : <p role="status" className="text-sm text-fg-2">History is unavailable right now.</p>}</Card>
          </section>}
          <Settings link={c} categories={categories} />
        </>}
      </article>
    </Container>
  );
}
