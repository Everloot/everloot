import type { Metadata } from "next";
import type { ReactNode } from "react";
import { EntityIcon } from "@/components/game/EntityIcon";
import { TooltipFrame } from "@/components/ui";
import { trailFor } from "@/lib/breadcrumbs";
import { pageMetadata } from "@/lib/seo";
import { CLIENT_LABEL } from "@kb/edges";
import { EntityPage } from "./entity";
import type { ShortPage } from "./short-page";

// The page of one mount, companion pet or currency, through the shared entity template: the header with its icon,
// the tooltip box and quick facts, In short and Open data. Every one is the game files' entry, labelled found in game
// files, unconfirmed until players confirm it.

/** The name line of a page whose name is the game files', in the words the title pages use. */
export const FILES_NAME = "The name is shown from the game files; players have not reported it yet.";

/** Whether players confirmed an entry; null when their reports could not be read, so neither word is said. */
export type Confirmed = boolean | null;
/** The files label for an entry not confirmed: without "unconfirmed" when the reports could not be read. */
export const filesLabel = (confirmed: Confirmed): string => (confirmed === null ? "Found in game files" : CLIENT_LABEL);

export interface Fact { label: string; value: ReactNode; numeric?: boolean }

/** A page's metadata: indexed, its description ending on the unconfirmed label unless players confirmed it or their reports could not be read. */
export function collectibleMetadata({ name, kind, path, confirmed = false, about }: { name: string; kind: string; path: string; confirmed?: Confirmed; about: string }): Metadata {
  return {
    ...pageMetadata({ title: `${name} (${kind})`, description: `${about}${confirmed ? "" : ` ${filesLabel(confirmed)}.`}`, path, image: `${path}/opengraph-image` }),
    robots: { index: true, follow: true },
  };
}

export function CollectiblePage({ list, path, name, kind, id, icon, confirmed = false, meta = [], lead, short, box, facts, summary }: {
  /** The list the page belongs to (its breadcrumb parent). */
  list: string;
  path: string; name: string; kind: string; id: number;
  icon?: string | null; confirmed?: Confirmed;
  /** The facts we hold, for a short page's line under the name. */
  meta?: ReactNode[];
  /** A short page's text of its own (a currency's description), in place of the box. */
  lead?: ReactNode;
  /** Set when we hold too little for the full layout (isShortPage). */
  short?: Omit<ShortPage, "path"> | null | false;
  /** The lines inside the tooltip box under the name, if any. */
  box?: ReactNode;
  facts: Fact[];
  summary: string[];
}) {
  const trail = [...(trailFor(list) ?? []), { name, path }];
  const label = confirmed ? `${name}, as players reported it` : `${name}, ${filesLabel(confirmed).toLowerCase()}`;
  return (
    <EntityPage
      name={name}
      jsonLd={{ name, path, identifier: `${kind.toLowerCase().replace(/\s+/g, "-")}:${id}` }}
      header={{ trail, title: name, icon: <EntityIcon src={icon} unconfirmed={confirmed === false} />, meta: short ? [kind, ...meta, confirmed ? null : filesLabel(confirmed)] : [kind, <span key="id" className="tabular-nums">ID {id}</span>] }}
      lead={short && lead}
      short={short && { ...short, path }}
      box={!short && <TooltipFrame name={name} label={label}>{box}</TooltipFrame>}
      // The id moves from the header line to the facts under "Data details".
      facts={short ? [...facts, { label: "ID", value: id, numeric: true }] : facts}
      summary={summary}
      openData={{ report: { type: kind, id, path }, text: [`${name} (${kind.toLowerCase()} ${id})`, ...summary, `Source: https://everloot.app${path}`].join("\n") }}
    />
  );
}
