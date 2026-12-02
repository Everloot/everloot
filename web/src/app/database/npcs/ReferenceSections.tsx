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
  return (
    <>
      {guides && guides.length > 0 && (
        <Entries id="guides" title="Related guides">
          {guides.map((guide) => (
            <li key={guide.href}>
              <Link href={guide.href} prefetch={false} className={LINK}>{guide.title}</Link>
              <p className="mt-1 text-meta text-muted">{guide.publisher}</p>
            </li>
          ))}
        </Entries>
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
      {videos && videos.length > 0 && (
        <Entries id="videos" title="Videos">
          {videos.map((video) => (
            <li key={video.href}>
              <a className={LINK} href={video.href}>{video.title}</a>
              <p className="mt-1 text-meta text-muted">{video.publisher}</p>
            </li>
          ))}
        </Entries>
      )}
      {sources && sources.length > 0 && (
        <Entries id="references" title="External references">
          {sources.map((source) => <li key={source.href}><a className={LINK} href={source.href}>{source.title}</a></li>)}
        </Entries>
      )}
    </>
  );
}
