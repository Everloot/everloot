import type { ReactNode } from "react";
import Link from "@/components/Link";
import { Card, SectionHeading } from "@/components/ui";
import { LINK } from "../entity";
import type { NpcReferences } from "./references";

function Entries({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <SectionHeading id={id} size="data">{title}</SectionHeading>
      <Card padding="none">
        <ul className="divide-y divide-line [&>li]:px-4 [&>li]:py-3">{children}</ul>
      </Card>
    </section>
  );
}

export function NpcReferenceSections({ references, item }: { references: NpcReferences; item: (id: number) => ReactNode }) {
  const { guides, outfit, sounds, videos, sources } = references;
  const links = [
    ...(guides ?? []).map((entry) => ({ ...entry, label: "Guide", anchor: "guides" })),
    ...(videos ?? []).map((entry) => ({ ...entry, label: "Video", anchor: "videos" })),
    ...(sources ?? []).map((entry) => ({ ...entry, label: "Reference", anchor: "references", publisher: null })),
  ];
  return (
    <>
      {links.length > 0 && (
        <section aria-labelledby="npc-related">
          <SectionHeading id="npc-related" size="data">Related</SectionHeading>
          <ul className="divide-y divide-line border-y border-line">
          {links.map((entry, i) => (
            <li key={`${entry.anchor}-${entry.href}`} id={i === 0 || links[i - 1].anchor !== entry.anchor ? entry.anchor : undefined} className="grid scroll-mt-24 grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-x-2 py-2 text-meta">
              <span className="text-muted">{entry.label}</span>
              <div>
                <Link href={entry.href} prefetch={false} className={LINK}>{entry.title}</Link>
                {entry.publisher && <span className="ml-2 text-muted">{entry.publisher}</span>}
              </div>
            </li>
          ))}
          </ul>
        </section>
      )}
      {outfit && outfit.length > 0 && (
        <Entries id="outfit" title="Outfit">
          {outfit.map((entry) => (
            <li key={entry.slot}>
              <span className="mr-2 text-meta text-muted">{entry.slot}</span>{item(entry.itemId)}
              <p className="mt-1 text-meta text-muted"><a className={LINK} href={entry.source.href}>{entry.source.title}</a></p>
            </li>
          ))}
        </Entries>
      )}
      {sounds && sounds.length > 0 && (
        <Entries id="sounds" title="Sounds">
          {sounds.map((sound) => (
            <li key={sound.href}>
              <p className="text-cell text-fg">{sound.title}</p>
              <p className="mt-1 text-meta text-muted">{sound.description} <a className={LINK} href={sound.source.href}>{sound.source.title}</a></p>
              <audio className="mt-2 max-w-full" aria-label={sound.title} controls preload="none" src={sound.href}>
                <a href={sound.href}>Listen to {sound.title}</a>
              </audio>
            </li>
          ))}
        </Entries>
      )}
    </>
  );
}
