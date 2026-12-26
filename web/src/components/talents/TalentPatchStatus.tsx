import { Disclosure } from "@/components/ui";
import {
  BLIZZARD_HOTFIXES, CLASS_HOTFIX_NOTES, HOTFIX_BUILD, HOTFIX_REVIEW_DATE, HOTFIX_REVIEW_LABEL,
} from "@/lib/talents/hotfixes";
import { utcDay } from "@/lib/time";

const source = <a href={BLIZZARD_HOTFIXES} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Blizzard hotfix notes</a>;

export function TalentPatchStamp({ builds }: { builds: readonly string[] }) {
  return <>
    <span>Client {builds.length === 1 ? "build" : "builds"} <span className="font-mono">{builds.join(", ")}</span></span>
    {builds.length === 1 && builds[0] === HOTFIX_BUILD && <span>Hotfixes reviewed through <time dateTime={HOTFIX_REVIEW_DATE}>{HOTFIX_REVIEW_LABEL}</time></span>}
    {source}
  </>;
}

export function TalentClassHotfixes({ build, slug }: { build: string; slug: string }) {
  const notes = CLASS_HOTFIX_NOTES[slug];
  if (build !== HOTFIX_BUILD || !notes?.length) return null;
  return (
    <Disclosure as="h2" summary="Recent talent hotfixes">
      <ul className="space-y-2 text-sm">
        {notes.map(({ date, text }) => <li key={date}><time dateTime={date} className="font-mono text-xs text-muted">{utcDay(date)}</time>{" · "}{text}</li>)}
      </ul>
      <p className="text-sm">{source}</p>
    </Disclosure>
  );
}
