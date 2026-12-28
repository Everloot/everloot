import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import { webApplicationJsonLd } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/Link";
import { collectionFactsFromRecords, handleCollectionGap } from "@kb/collection-gap";
import {
  ANOTHER_CHARACTER_NOTE, COMPLETION_AGREEMENT, completionEmptyState, completionProgress, droppedCharactersNote, overviewOf,
} from "@kb/completion";
import { loadAgreedMounts, MOUNT_REPORTS_UNREAD } from "@/lib/collectibles";
import { loadCompletion } from "@/lib/completion-store";
import { withFilesNames } from "@/lib/files-names";
import { loadSiteAssets } from "@/lib/game-assets";
import { STORAGE_UNREACHABLE, uploadStore } from "@/lib/upload-store";
import { dataAgeLabel } from "@/lib/data-age";
import CompletionView, { CharacterClosest } from "./CompletionView";
import { CategoryDetail, OverviewTiles, TotalBar } from "./OverviewView";
import { categoryIcon } from "./category-icon";
import MountsView from "./MountsView";
import RememberCharacter from "./RememberCharacter";
import { GAP_VIEW, MOUNTS_VIEW, showOf, viewHref, type ViewQuery } from "./overview";
import { trailFor } from "@/lib/breadcrumbs";
import { TRACKER_NEEDS } from "@/lib/completion-lists";
import { Card, Container, DataTitle, Disclosure, EmptyState, Field, GET_THE_ADDON, LinkTabs, SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";

const HEADING = "Collections";
const lede = "Browse WoW: Forever collection lists and look up your character’s progress.";

export const metadata: Metadata = {
  ...pageMetadata({ title: "WoW Forever Collections: Achievements, Reputation, Titles", description: "Owned versus missing in a WoW: Forever collection, plus a character's achievement, reputation, title and quest progress. Lists come from agreeing uploads.", path: "/tools/collections" }),
};

/** Players confirm an entry; the words on it can be the files'. */
const FILES_NAMES_NOTE = "Players confirm that an entry is in the game. Where they reported it under another name than the English game files use, the files' name is shown.";
const NO_LIST = `No list is public yet. An entry appears once ${COMPLETION_AGREEMENT} installs from different addresses report the same achievement, faction, title or quest chain.`;

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

const className = (cls: string) => `${cls[0] ?? ""}${cls.slice(1).toLowerCase()}`;

function InstallField({ id, install }: { id: string; install: string }) {
  return (
    <Field label="Install ID" name="install" defaultValue={install} aria-describedby={id} autoComplete="off" autoCapitalize="none" spellCheck={false} required mono />
  );
}

function InstallHint({ id }: { id: string }) {
  return (
    <p id={id} className="text-sm text-fg-2">
      Run <code className="text-fg">/everloot status</code> in game. Copy the ID in parentheses on the first line.
    </p>
  );
}

function CompletionLookup({ install, character, view, show, upload = true }: { install: string; character: string; view: string; show: string; upload?: boolean }) {
  return (
    <form method="get" className="space-y-2">
      {view && <input type="hidden" name="view" value={view} />}
      {view && showOf(show) !== "all" && <input type="hidden" name="show" value={showOf(show)} />}
      <InstallHint id="completion-install-hint" />
      <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
        <div className="min-w-32 flex-1"><InstallField id="completion-install-hint" install={install} /></div>
        <button type="submit" className="btn btn-primary shrink-0 text-sm">Show progress</button>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-3">
        <details open={character.trim() ? true : undefined}>
          <summary className="min-h-11 w-fit cursor-pointer py-2.5 text-sm text-fg-2">Character key (optional)</summary>
          <div className="max-w-xs space-y-2 pb-2">
            <Field label="Character key" name="character" defaultValue={character} maxLength={8} autoComplete="off" autoCapitalize="none" spellCheck={false} mono />
            <p className="text-sm text-fg-2">Leave blank to choose from the characters shared by this install.</p>
          </div>
        </details>
        {upload && <Link href="/upload" className="inline-flex min-h-11 items-center text-sm text-fg-2 underline decoration-edge underline-offset-4 hover:text-fg">Upload addon data</Link>}
      </div>
    </form>
  );
}

/**
 * How progress gets here, before the lookup that needs an install ID: a visitor without the addon has none to type.
 * The lookup stays one click away, and open when an ID was already given.
 */
function ConnectAddon({ install, character, view, show }: { install: string; character: string; view: string; show: string }) {
  return (
    <Card padding="sm" as="section" aria-labelledby="connect-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <h2 id="connect-heading" className="text-base font-semibold text-fg">Connect the addon</h2>
          <p className="max-w-prose text-sm text-fg-2">
            See what your character has done. Install the addon, then upload its file and share your collection ownership,
            with the grant Everloot issues once it has checked the character is yours.
          </p>
          {!install.trim() && <RememberCharacter install="" character="" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={GET_THE_ADDON.href} className="btn text-sm">{GET_THE_ADDON.label}</Link>
          <Link href="/upload" className="btn text-sm">Upload addon data</Link>
        </div>
      </div>
      <Disclosure summary="Already connected? Open your progress" open={Boolean(install.trim())}>
        <CompletionLookup install={install} character={character} view={view} show={show} upload={false} />
      </Disclosure>
    </Card>
  );
}

async function gapView({ collection, install }: { collection: string; install: string }) {
  const corpus = await uploadStore.loadCorpus();
  const facts = corpus.unreachable ? null : collectionFactsFromRecords(corpus.records);
  const hasRecords = facts !== null && facts.catalog.length + facts.owned.length > 0;
  const answer = facts && hasRecords && collection.trim() && install.trim() ? handleCollectionGap({ collection, ownerInstallId: install }, facts) : null;
  const mountsAction = { href: viewHref({ view: MOUNTS_VIEW }), label: "Browse mounts" };
  return (
    <section aria-labelledby="gap-heading">
      <SectionHeading id="gap-heading">Collection gap</SectionHeading>
      {hasRecords ? (
        <Card padding="sm" className="space-y-3">
          <p className="text-sm text-fg-2">Name a collection, such as Mounts, to compare your upload with the public list.</p>
          <InstallHint id="gap-install-hint" />
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="view" value={GAP_VIEW} />
            <div className="min-w-32 flex-1"><Field label="Collection" name="collection" defaultValue={collection} required /></div>
            <div className="min-w-32 flex-1"><InstallField id="gap-install-hint" install={install} /></div>
            <button type="submit" className="btn btn-primary shrink-0 text-sm">Show the gap</button>
          </form>
        </Card>
      ) : facts ? (
        <EmptyState message="No collection list yet. An item joins a list once 3 installs agree on it and its source." action={mountsAction} />
      ) : (
        <Card padding="sm" className="space-y-2">
          <p className="text-sm text-fg-2" role="status">{STORAGE_UNREACHABLE}</p>
          <Link href={mountsAction.href} className="btn text-sm">{mountsAction.label}</Link>
        </Card>
      )}
      {answer && (
        <Card padding="sm" className="mt-3 space-y-2">
          <pre className="whitespace-pre-wrap text-sm text-fg [overflow-wrap:anywhere]">{answer}</pre>
          <p className="text-meta text-muted">{dataAgeLabel(corpus.dataAsOf)}</p>
        </Card>
      )}
    </section>
  );
}

/** The files' mount list, player-first: the mounts 3 installs list under the "Mounts" collection lead. */
async function mountsView() {
  const agreed = await loadAgreedMounts();
  return (
    <>
      <p className="text-meta text-muted">{agreed ? dataAgeLabel(agreed.dataAsOf ?? undefined) : MOUNT_REPORTS_UNREAD}</p>
      <MountsView agreedSpellIds={agreed?.spellIds ?? null} />
    </>
  );
}

async function completionOverview({ install, character, view, show }: { install: string; character: string; view: string; show: string }) {
  const form = <CompletionLookup install={install} character={character} view={view} show={show} />;
  const connect = <ConnectAddon install={install} character={character} view={view} show={show} />;
  const completion = await loadCompletion(install);
  if (!completion) {
    return (
      <>
        <Card padding="sm"><p className="text-sm text-fg-2" role="status">Completion data is unavailable right now. Progress and catalog counts are unrecorded.</p></Card>
        {connect}
      </>
    );
  }
  // The English game files' names, as on the database pages. Only here: the MCP tool reads the same facts and keeps the reported words.
  const facts = { ...completion.facts, ...withFilesNames(completion.facts) };
  const progress = install.trim() ? completionProgress(install, character, facts) : null;
  const failedLookup = progress && completionEmptyState(progress);
  // Only live sharing grants can make a character visible in these facts.
  const chosen = progress?.characters[0] ?? null;
  const owned = chosen ? facts.owned.find((c) => c.characterKey === chosen.characterKey) ?? null : null;
  const overview = overviewOf(facts, owned);
  const q: ViewQuery = owned ? { install, character: owned.characterKey } : {};
  const hasList = overview.total.total > 0;
  const dropped = progress && !failedLookup && droppedCharactersNote(progress);
  const others = owned ? facts.owned.slice().sort((a, b) => a.characterKey.localeCompare(b.characterKey)) : [];
  const detail = overview.categories.find((c) => c.id === view);
  // Only the tiles show icons: a slow icon list must not hold up a category, an empty catalog or the storage notice.
  const assets = hasList && !detail ? await loadSiteAssets() : null;

  return (
    <>
      {failedLookup && <CompletionView progress={progress} />}
      {dropped && <p className="text-sm text-fg-2" role="status">{dropped}</p>}
      {owned || (detail && hasList && !failedLookup) ? (
        <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
          <div className="min-w-0 flex-1 basis-64">
            <Disclosure as="h2" summary={owned ? "Change character lookup" : "Look up your progress"}>{form}</Disclosure>
          </div>
          {owned
            ? <RememberCharacter key={`${install}:${owned.characterKey}`} install={install} character={owned.characterKey} />
            : <RememberCharacter install="" character="" view={detail?.id} />}
        </div>
      ) : connect}
      {others.length > 1 && (
        <LinkTabs
          label="Character"
          tabs={others.map((c) => ({
            href: viewHref({ install, character: c.characterKey, view: detail?.id, show: detail ? showOf(show) : undefined }),
            label: <>{className(c.class)} {c.level} <span className="ml-1 font-mono text-xs text-muted">{c.characterKey}</span></>,
            current: c.characterKey === chosen?.characterKey,
          }))}
        />
      )}
      {chosen && others.length <= 1 && (
        <p className="text-sm text-fg">{className(chosen.class)} level {chosen.level} <span className="font-mono text-xs text-muted">key {chosen.characterKey}</span></p>
      )}
      {!hasList ? (
        <EmptyState message={NO_LIST} />
      ) : detail ? (
        <CategoryDetail facts={facts} character={owned} cat={detail} q={q} show={showOf(show)} categories={overview.categories} />
      ) : (
        <>
          {owned
            ? <TotalBar overview={overview} />
            : <SectionHeading id="completion-catalog" note={`${overview.total.total.toLocaleString("en-US")} ${overview.total.total === 1 ? "entry" : "entries"} reported by players`}>Browse the public catalog</SectionHeading>}
          <OverviewTiles overview={overview} q={q} measured={owned !== null} icon={categoryIcon(facts, assets)} />
          {chosen && (
            <Card as="section" aria-labelledby="closest-heading" className="space-y-4">
              <h2 id="closest-heading" className="text-lg font-semibold text-fg">Closest to done</h2>
              <CharacterClosest c={chosen} />
            </Card>
          )}
        </>
      )}
      {owned && <p className="text-xs text-muted">{ANOTHER_CHARACTER_NOTE}</p>}
      {hasList && <p className="text-meta text-muted">{FILES_NAMES_NOTE}</p>}
      <p className="text-meta text-muted">{dataAgeLabel(completion.dataAsOf)}</p>
    </>
  );
}

export default async function CollectionsPage(
  props: {
    searchParams: Promise<{ collection?: string | string[]; install?: string | string[]; character?: string | string[]; view?: string | string[]; show?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const collection = one(searchParams.collection);
  const install = one(searchParams.install);
  const character = one(searchParams.character);
  // A link that names a collection (the old form) opens the gap view.
  const view = one(searchParams.view) || (collection.trim() ? GAP_VIEW : "");
  const gap = view === GAP_VIEW;
  const mounts = view === MOUNTS_VIEW;

  return (
    <Container width="data">
      <JsonLd data={webApplicationJsonLd({ name: HEADING, path: "/tools/collections", description: lede })} />
      <article>
        <DataTitle
          title={HEADING}
          meta={<span>{lede}</span>}
          trail={trailFor("/tools/collections")!}
          aside={(gap || mounts) && <Link href="/upload" className="btn btn-sm">Upload addon data</Link>}
        />
        <LinkTabs
          label="View"
          tabs={[
            { href: viewHref({ install, character }), label: "Completion", current: !gap && !mounts },
            { href: viewHref({ view: GAP_VIEW, install, collection }), label: "Collection gap", current: gap },
            { href: viewHref({ view: MOUNTS_VIEW }), label: "Mounts", current: mounts },
          ]}
        />
        <div className="mt-4 space-y-4 sm:space-y-6">
          {gap
            ? await gapView({ collection, install })
            : mounts
              ? await mountsView()
              : await completionOverview({ install, character, view, show: one(searchParams.show) })}
        </div>
        <div className="mt-8">
          <Disclosure summary="Where do done and missing come from?">
            <p>
              An entry joins a list when {COMPLETION_AGREEMENT} installs agree on it. Done and missing are what one
              install&apos;s character uploaded, read against those lists. This view uses uploaded records, not a
              Battle.net profile.
            </p>
            <p>
              {TRACKER_NEEDS} Remembering a character keeps its install id and key in this browser only.
            </p>
          </Disclosure>
        </div>
      </article>
    </Container>
  );
}
