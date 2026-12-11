"use client";

import { useState } from "react";
import Link from "@/components/Link";
import Segmented from "@/components/ui/Segmented";
import type { MapZoneView, MarkKind } from "./entity-map";

/** Each kind's legend label, shape and colour. Filled when agreed, hollow (the same colour as an edge) when only the game files give it. */
const KINDS: Record<MarkKind, { label: string; shape: string; fill: string; edge: string }> = {
  npc: { label: "NPC", shape: "rounded-full", fill: "bg-accent", edge: "border-accent" },
  vendor: { label: "Vendor", shape: "rounded-full", fill: "bg-warning", edge: "border-warning" },
  giver: { label: "Quest giver", shape: "rounded-full", fill: "bg-accent", edge: "border-accent" },
  turnin: { label: "Turn-in", shape: "rounded-full", fill: "bg-warning", edge: "border-warning" },
  object: { label: "Object", shape: "rounded-[2px]", fill: "bg-fg", edge: "border-fg" },
  entrance: { label: "Dungeon or raid entrance", shape: "rotate-45", fill: "bg-fg", edge: "border-fg" },
  flight: { label: "Flight master", shape: "rounded-t-full", fill: "bg-fg", edge: "border-fg" },
  place: { label: "Place", shape: "rounded-full", fill: "bg-fg-2", edge: "border-fg-2" },
};
const ORDER = Object.keys(KINDS) as MarkKind[];
/** Drawing order: the many places and plain NPCs first, the rarer kinds after, so a vendor beside NPCs stays visible. */
const UNDER: MarkKind[] = ["place", "npc"];
const layer = (k: MarkKind) => (UNDER.includes(k) ? UNDER.indexOf(k) : UNDER.length);

function Mark({ kind, agreed, className = "" }: { kind: MarkKind; agreed: boolean; className?: string }) {
  const k = KINDS[kind];
  return <span aria-hidden="true" data-mark={kind} data-agreed={agreed} className={`block h-3 w-3 ${k.shape} ${agreed ? k.fill : `border-2 ${k.edge}`} ${className}`.trim()} />;
}

/**
 * An entity's positions on its zone's map, one zone at a time with a switcher when they span zones, each kind in its
 * colour and a legend of the kinds shown. The art loads lazily (it sits under the fold on most pages), and the
 * picture is decoration for the pin tables below, which carry the same positions as text.
 */
export default function EntityMap({ name, zones, heading = "Map" }: { name: string; zones: MapZoneView[]; heading?: string }) {
  const [shown, setShown] = useState(zones[0]?.mapId);
  const zone = zones.find((z) => z.mapId === shown) ?? zones[0];
  if (!zone) return null;
  const kinds = ORDER.filter((k) => zone.marks.some((m) => m.kind === k));
  const hollow = zone.marks.some((m) => !m.agreed);
  const heat = zone.heat;
  const what = [
    ...(zone.marks.length || !heat ? [`${zone.marks.length} ${zone.marks.length === 1 ? "position" : "positions"}`] : []),
    ...(heat ? [`a heat layer of where players met it, from ${heat.installs} installs`] : []),
  ].join(", ");
  return (
    <section data-entity-map aria-labelledby="entity-map" className="mb-6">
      <h2 id="entity-map" className="mb-2 text-h2-sm text-fg sm:text-h2">{heading}</h2>
      {zones.length > 1 && (
        <div data-zone-switcher className="mb-2 max-w-full overflow-x-auto">
          <Segmented label={`Zones where ${name} is placed`} value={zone.mapId} onChange={setShown} options={zones.map((z) => ({ value: z.mapId, label: z.name }))} />
        </div>
      )}
      <figure className="max-w-3xl">
        <div role="group" aria-label={`${name} on the map of ${zone.name}: ${what}`} className="relative overflow-hidden rounded-card border border-line bg-panel" style={{ aspectRatio: zone.ratio }}>
          {/* The zone's picture from the asset bucket as it is; next/image would only proxy it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={zone.mapId} src={zone.art} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
          {/* The heat layer (#1838): published cells only, under the marks, stronger where more installs met the creature. */}
          {heat && (
            <svg data-heat-layer data-heat-size={heat.size} aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full text-warning">
              {heat.cells.map(([x, y, n]) => (
                <rect key={`${x}-${y}`} data-heat-cell x={x} y={y} width={heat.size} height={heat.size} fill="currentColor" fillOpacity={0.3 + 0.45 * (n / heat.max)} />
              ))}
            </svg>
          )}
          {/* Each dot names itself while hovered or focused, the name on the side with room (the frame clips past its edge). */}
          {[...zone.marks].sort((a, b) => layer(a.kind) - layer(b.kind)).map((m, i) => (
            <span key={`${m.kind}-${m.x}-${m.y}-${i}`} role="img" tabIndex={0} aria-label={`${m.label} · ${m.x}, ${m.y}`} className="group absolute -translate-x-1/2 -translate-y-1/2 rounded-full p-1 outline-none hover:z-10 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-fg" style={{ left: `${m.x}%`, top: `${m.y}%` }}>
              <Mark kind={m.kind} agreed={m.agreed} className="ring-2 ring-black/60" />
              <span aria-hidden="true" data-mark-label className={`pointer-events-none absolute top-1/2 hidden -translate-y-1/2 whitespace-nowrap rounded border border-line bg-panel px-1.5 py-0.5 text-xs text-fg group-hover:block group-focus-visible:block ${m.x > 60 ? "right-full mr-1" : "left-full ml-1"}`}>{m.label}</span>
            </span>
          ))}
        </div>
        <figcaption data-map-legend className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          {kinds.map((k) => <span key={k} className="inline-flex items-center gap-1.5"><Mark kind={k} agreed />{KINDS[k].label}</span>)}
          {hollow && <span>Hollow: from the game files, unconfirmed</span>}
          {heat && (
            <span data-heat-label className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="block h-3 w-3 rounded-[2px] bg-warning/60" />
              {`Heat: where players met ${name}, from player uploads · ${heat.installs} ${heat.installs === 1 ? "install" : "installs"}`}
            </span>
          )}
          <Link href={zone.href} className="ml-auto text-meta text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Open on the world map</Link>
        </figcaption>
      </figure>
    </section>
  );
}
