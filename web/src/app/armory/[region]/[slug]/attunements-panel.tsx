import Link from "@/components/Link";
import { Card, Disclosure } from "@/components/ui";
import type { ArmoryCharacter } from "@/lib/armory-store";
import { evaluateAttunement, type AttunementChain, type AttunementStep, type AttunementStepState } from "@/lib/attunements";
import catalog from "../../../../../../addon/data/attunements.json";
import { link } from "../../parts";

// The class chains (a mount, a weapon) belong to the addon, where the class is known; the Armory shows raids and dungeons.
const chains = (catalog as readonly AttunementChain[]).filter((chain) => chain.kind !== "class");
const phaseLabel: Record<AttunementStep["phase"], string> = { before: "Before the run", inside: "In the instance", after: "After the run" };
const stateLabel: Record<AttunementStepState, string> = { complete: "Completed", next: "Next", blocked: "Prerequisites pending", unknown: "Unknown" };
const utcDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});

type Progress = ReturnType<typeof evaluateAttunement>;

function progressLabel(chain: AttunementChain, progress: Progress) {
  if (progress.complete) return chain.entryItem ? "Final quest recorded" : "Tracked quests completed";
  if (!progress.asOf) return "Quest progress unavailable";
  const count = progress.steps.filter(({ state }) => state === "complete").length;
  return `${count} recorded`;
}

export function OnyxiaAttunementSummary({ character }: { character: ArmoryCharacter }) {
  const chain = chains.find(({ instanceId }) => instanceId === 249);
  if (!chain) return null;
  const progress = evaluateAttunement(chain, character.faction, character.details?.quests, Date.now() / 1000, character.level);
  if (!progress.route) return null;
  return <a href="#attunements" className={`flex min-h-11 flex-wrap items-center justify-between gap-x-3 border-t border-line text-sm ${link}`}>
    <span>Onyxia attunement</span><span className="text-meta">{progressLabel(chain, progress)}</span>
  </a>;
}

function AttunementCard({ chain, progress }: { chain: AttunementChain; progress: Progress }) {
  const next = progress.complete ? [] : progress.steps.filter(({ state }) => state === "next");
  const names = new Map(progress.steps.map(({ step }) => [step.id, step.name]));
  const prerequisiteNames = (ids: readonly number[]) => ids.map((id) => names.get(id)).join(", ");
  const opensAt = chain.opensAt === undefined ? null : new Date(chain.opensAt * 1000);
  const headingId = `attunement-${chain.id}`;
  const sources = chain.sources ?? [];
  return <Card as="section" className="space-y-3" aria-labelledby={headingId} data-attunement-chain={chain.id}>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <div>
        <h3 id={headingId} className="text-base font-semibold text-fg">{chain.name}</h3>
        <p className="text-meta text-fg-2">
          {chain.kind === "dungeon" ? "Tracked quest progress" : progress.route ? "Raid attunement" : "Raid"}
          {progress.route && progress.route.faction !== "Both" && <> · {progress.route.faction}</>}
        </p>
      </div>
      {opensAt && <p className="text-meta text-fg-2">
        {progress.upcoming ? "Opens" : "Announced opening"} <time dateTime={opensAt.toISOString()}>{utcDate.format(opensAt)}</time>
      </p>}
    </div>
    {progress.route ? <>
      {progress.asOf && <p className="text-sm font-medium text-fg">{progressLabel(chain, progress)}</p>}
      {next.length > 0 && <div className="space-y-1 border-l-2 border-accent pl-3">
        <h4 className="text-sm font-medium text-fg">Next in tracked order</h4>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {next.map(({ step }) => <li key={step.id}><Link href={`/database/quests/${step.id}`} className={link}>{step.name}</Link></li>)}
        </ul>
      </div>}
      {chain.entryItem && <p className="text-sm text-fg-2">
        Bring the <Link href={`/database/items/${chain.entryItem.id}`} className={link}>{chain.entryItem.name}</Link> in your bags to enter. The addon can check current bag contents.
      </p>}
      <Disclosure wide summary="Quest path">
        <ol className="divide-y divide-line border-l border-line pl-3">
          {progress.steps.map(({ step, state }) => <li key={step.id} className="space-y-1 py-2 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <Link href={`/database/quests/${step.id}`} className={link}>{step.name}</Link>
              <span className={state === "next" && !progress.complete ? "text-meta font-medium text-accent" : "text-meta text-fg-2"}>
                {state === "next" && progress.complete ? "Unrecorded" : stateLabel[state]}
              </span>
            </div>
            <p className="text-meta text-fg-2">{phaseLabel[step.phase]}{step.location && <> · {step.location}</>}</p>
            {step.instruction && <p>{step.instruction}</p>}
            {step.minLevel !== undefined && <p className="text-meta">Minimum level {step.minLevel}.</p>}
            {!!step.allOf?.length && <p className="text-meta">Requires {prerequisiteNames(step.allOf)}.</p>}
            {!!step.anyOf?.length && <p className="text-meta">Any one of {prerequisiteNames(step.anyOf)}.</p>}
            {step.prerequisitesUnverified && <p className="text-meta">Quest prerequisites unverified.</p>}
          </li>)}
        </ol>
      </Disclosure>
      {chain.id === "onyxia" && <Link href="/news/wow-forever-raids-dec-9-onyxia-attunement" className={`inline-flex min-h-11 items-center text-sm ${link}`}>Full attunement guide</Link>}
    </> : <p className="text-sm text-fg-2">{chain.routes.length ? "Quest path unavailable for this faction." : "Entry requirements unverified"}</p>}
    {sources.length > 0 && <details>
      <summary className="min-h-11 cursor-pointer py-3 text-meta text-fg">Sources</summary>
      <ul className="space-y-2 text-meta">
        {sources.map((source) => {
          const url = new URL(source);
          const reference = url.pathname.split("/").filter(Boolean).slice(-2).join("/").replaceAll("-", " ");
          return <li key={source}>
            <Link href={source} prefetch={false} className={link}>{url.hostname.replace(/^www\./, "")} · {reference}</Link>
          </li>;
        })}
      </ul>
    </details>}
  </Card>;
}

export function CharacterAttunements({ character }: { character: ArmoryCharacter }) {
  const quests = character.details?.quests;
  const now = Date.now() / 1000;
  const progress = chains.map((chain) => ({ chain, result: evaluateAttunement(chain, character.faction, quests, now, character.level) }));
  return <section aria-label="Character attunements" className="space-y-3">
    <p className="text-meta text-fg-2">
      {quests ? <>From Blizzard&apos;s API, read <time dateTime={quests.asOf}>{utcDate.format(new Date(quests.asOf))}</time>.</> : "Quest progress unavailable."}
      {progress.some(({ result }) => result.maybeTruncated) && <> The quest snapshot may be incomplete. Missing quests show as unknown.</>}
    </p>
    {progress.map(({ chain, result }) => <AttunementCard key={chain.id} chain={chain} progress={result} />)}
  </section>;
}
