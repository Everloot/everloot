import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { trailFor } from "@/lib/breadcrumbs";
import ShowcaseSections, { ShowcaseHeader } from "@/components/showcase/ShowcaseSections";
import { Card, Container, PageHeader, SectionHeading } from "@/components/ui";
import { signInPath } from "@/lib/auth/return-to";
import { factSections, withFacts } from "@/lib/character-facts";
import { loadFactNames } from "@/lib/character-facts-names";
import { buildShowcase, characterPath, FOOTER_LINE, SECTION_TITLES, type SectionKey } from "@/lib/character-showcase";
import { privateSyncOn, SYNC_CATEGORIES, type SyncCategory } from "@/lib/private-sync";
import { ownCharacterFacts, ownSyncedLink, type OwnCategory, type OwnSyncedLink } from "@/lib/private-sync-store";
import { validId } from "@/lib/saved-builds";
import { getUser } from "@/lib/supabase/server";
import { ownCharacterArmory } from "@/lib/character-armory";
import { loadItemTips, loadSiteAssets } from "@/lib/game-assets";
import { ArmoryPart } from "@/app/characters/armory-part";
import { GATHERING_GUIDE_SLUGS } from "@/lib/gathering-guide";
import { professionByName, professionHref } from "@/lib/professions";

/**
 * /me/characters/links/<id>: the signed-in preview of one of the account's linked characters, with everything it
 * synced, switched on for the public page or not (showcase plan S5), and Blizzard's data for the armory character
 * it is associated with. Only the account that holds the link sees it;
 * any other id is a 404. Read on every request, never cached and never indexed. 404 until EVERLOOT_PRIVATE_SYNC=1.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Character preview", robots: { index: false, follow: false } };

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
/** The section each category fills on the page. */
const SECTION: Record<SyncCategory, SectionKey> = { raids: "raids", achievements: "collections", gold: "gold" };

type Params = { params: Promise<{ id: string }> };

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
                <span className="text-fg">{SECTION_TITLES[SECTION[category]]}{category === "achievements" ? " (titles)" : ""}</span>
                <span className="text-fg-2">
                  Sync {sync ? "on" : "off"} · Public {shown && l.pagePublic ? "on" : shown ? "on once the page is public" : "off"}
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

export default async function LinkPreviewPage({ params }: Params) {
  if (!privateSyncOn()) notFound();
  const { id } = await params;
  if (!validId(id)) notFound();
  const user = await getUser();
  if (!user) redirect(signInPath(`/me/characters/links/${id}`));
  let found: OwnSyncedLink | null;
  let categories: OwnCategory[] = [];
  try {
    found = await ownSyncedLink(user.id, id);
    if (found) categories = await ownCharacterFacts(user.id, id);
  } catch {
    return (
      <Container width="reading">
        <PageHeader trail={trailFor("/settings")!.slice(0, 1)} title="Character preview" />
        <p role="alert" className="text-fg-2">Your character is unavailable right now. Try again in a minute.</p>
      </Container>
    );
  }
  if (!found) notFound();
  const c = found;
  const facts = categories.flatMap((x) => (x.fact ? [x.fact] : []));
  const now = new Date();
  const path = characterPath(c.ruleset, c.realm, c.name);
  const showcase = buildShowcase(withFacts({
    sample: false, path, name: c.name, level: c.level, race: c.race, class: c.class, faction: c.faction, realm: c.realm, title: null, guild: null,
    lastUpload: new Date(c.lastUploadAt).toISOString().slice(0, 10),
    gear: { state: "empty" }, stats: { state: "unsupported" }, talents: { state: "empty" }, pvp: { state: "empty" }, professions: { state: "empty" }, reputations: { state: "empty" },
    raids: { state: "empty" }, collections: { state: "empty" }, gold: { state: "empty" },
  }, facts.length ? factSections(facts, await loadFactNames(facts), now) : {}), now);
  // Blizzard's data for the associated armory character: every part here; the public page shows a part only while its switch is on.
  const armory = c.status === "linked" ? await ownCharacterArmory(user.id, id) : null;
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
              This character is frozen: another account also linked it. Nothing synced is kept or shown for it until we look at it.
            </p>
          )}
        </Card>
        <Settings link={c} categories={categories} />
        <div className="space-y-8" data-part="preview">
          {/* Only the sections sync still fills: the rest come from Blizzard's API, below. */}
          {c.status === "linked" && <ShowcaseSections showcase={{ ...showcase, sections: showcase.sections.filter((x) => x.key === "raids" || x.key === "collections" || x.key === "gold") }} preview />}
          <p className="text-sm text-fg-2">{FOOTER_LINE}</p>
        </div>
        {armory && (
          <div className="space-y-2">
            <p className="text-sm text-fg-2">
              The public page shows each part below only while its section switch is on: Gear, Stats, Talents, PvP,
              Professions, Reputations, and Collections for achievements and completed quests.
            </p>
            <ArmoryPart armory={armory} tips={tips} planLink={c.ruleset.toLowerCase() === "forever" ? (name) => {
              const profession = professionByName(name);
              if (profession && !GATHERING_GUIDE_SLUGS.has(profession.slug)) return `${professionHref(profession.slug)}?character=${id}`;
            } : undefined} />
          </div>
        )}
      </article>
    </Container>
  );
}
