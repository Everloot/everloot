"use client";

import { useId, useState, type KeyboardEvent } from "react";
import GameIcon from "@/components/game/GameIcon";
import { Card, SectionHeading, TooltipLines } from "@/components/ui";
import type { Node, Tree } from "@kb/legacy-perks/catalog";
import type { PerkArt } from "./perk-art";
import { createPlanner, isPlannable, orderedPerks, perkName, treeName, type Purchase } from "./plan";

const rankButton = "btn btn-sm px-3 disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-muted";
const axis = (nodes: Node[], key: "x" | "y") =>
  [...new Set(nodes.flatMap((node) => node[key] === null ? [] : [node[key]]))].sort((a, b) => a - b);
const directions = {
  ArrowUp: ["y", -1],
  ArrowDown: ["y", 1],
  ArrowLeft: ["x", -1],
  ArrowRight: ["x", 1],
} as const;

export default function LegacyTree({ tree, art, planner, purchases, onChange }: {
  tree: Tree;
  art?: PerkArt;
  planner: ReturnType<typeof createPlanner>;
  purchases: Purchase[];
  onChange: (purchases: Purchase[]) => void;
}) {
  const titleId = useId();
  const detailId = useId();
  const arrowId = useId();
  const [selected, select] = useState<number>();
  const [choices, setChoices] = useState<Partial<Record<number, number>>>({});
  const nodes = orderedPerks(tree.nodes).filter(isPlannable);
  const columns = axis(nodes, "x");
  const rows = axis(nodes, "y");
  const width = Math.max(columns.length, 1);
  let height = rows.length;
  const tiles = nodes.map((node) => {
    const x = node.x === null ? -1 : columns.indexOf(node.x);
    const y = node.y === null ? -1 : rows.indexOf(node.y);
    const bought = purchases.filter(([id]) => id === node.id);
    const entry = node.entries.find((e) => e.id === (bought[0]?.[1] ?? choices[node.id])) ?? node.entries[0];
    const limit = node.kind === "choice" ? entry?.maxRanks : node.ranks.value;
    return { node, x: Math.max(x, 0), y: x < 0 || y < 0 ? height++ : y, bought, entry, limit };
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  const positions = new Map(tiles.map((tile) => [tile.node.id, tile]));
  const active = positions.get(selected ?? -1) ?? tiles[0];
  const name = treeName(tree);
  const firstColumn = axis(tree.nodes, "x")[0];
  const tileId = (nodeId: number) => `${titleId}-perk-${nodeId}`;
  const next = active && planner.next(purchases, active.node, active.entry?.id);
  const remaining = active?.bought.length ? planner.remove(purchases, active.node.id) : null;
  const addRank = () => { if (next && "purchase" in next) onChange([...purchases, next.purchase]); };
  const removeRank = () => { if (remaining) onChange(remaining); };

  function handleTileKey(event: KeyboardEvent<HTMLButtonElement>, tile: (typeof tiles)[number]) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (key === "+" || key === "=" || key === "-") {
      event.preventDefault();
      if (key === "-") removeRank();
      else addRank();
      return;
    }
    if (!Object.hasOwn(directions, key)) return;
    event.preventDefault();
    const [axis, step] = directions[key as keyof typeof directions];
    const crossAxis = axis === "x" ? "y" : "x";
    const candidates = step > 0 ? tiles : tiles.toReversed();
    const target = candidates.find((other) =>
      other[crossAxis] === tile[crossAxis] && (other[axis] - tile[axis]) * step > 0);
    if (target) event.currentTarget.ownerDocument.getElementById(tileId(target.node.id))?.focus();
  }

  return (
    <Card as="section" aria-labelledby={titleId} padding="sm">
      <SectionHeading id={titleId} as="h3" size="data">{name ? `${name} tree` : "Legacy tree"}</SectionHeading>
      {active && next && (
        <>
          <div data-legacy-grid className="relative grid auto-rows-fr" style={{ gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))` }}>
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${width * 100} ${height * 100}`} preserveAspectRatio="none">
              <defs>
                <marker id={arrowId} markerWidth="5" markerHeight="6" refX="3" refY="3" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M0 0 5 3 0 6Z" className="fill-muted" />
                </marker>
              </defs>
              {tiles.flatMap(({ node, x, y }) => node.prereqs.map((prereq) => {
                const from = positions.get(prereq.nodeId);
                if (!from) return null;
                const start = [from.x * 100 + 50, from.y * 100 + 50];
                const middle = [(from.x + x) * 50 + 50, (from.y + y) * 50 + 50];
                const end = [x * 100 + 50, y * 100 + 50];
                return <polyline key={`${node.id}-${prereq.nodeId}`} points={[start, middle, end].map((p) => p.join(",")).join(" ")}
                  markerMid={`url(#${arrowId})`} fill="none" strokeWidth={1.5} vectorEffect="non-scaling-stroke"
                  strokeDasharray={prereq.rule === null ? "3 3" : undefined} className="stroke-muted" />;
              }))}
            </svg>
            {tiles.map((tile) => {
              const { node, x, y, bought, entry, limit } = tile;
              const perk = perkName(node);
              const icon = entry && art?.[entry.id]?.icon;
              const rankId = `${titleId}-rank-${x}-${y}`;
              const startId = `${tileId(node.id)}-start`;
              const startsTree = node.x === firstColumn && !node.prereqs.length &&
                !tree.gates.some((gate) => gate.guards.includes(node.id));
              const isActive = active.node.id === node.id;
              return (
                <div key={node.id} className="relative flex min-h-28 px-2 py-3" style={{ gridColumn: x + 1, gridRow: y + 1 }}>
                  <button type="button" id={tileId(node.id)} aria-label={perk} aria-describedby={startsTree ? `${rankId} ${startId}` : rankId}
                    aria-controls={detailId} aria-pressed={isActive} tabIndex={isActive ? 0 : -1}
                    onFocus={() => select(node.id)} onClick={() => select(node.id)} onKeyDown={(event) => handleTileKey(event, tile)}
                    className="flex w-full min-w-0 flex-col items-center justify-center gap-1 rounded-control border border-edge bg-canvas p-1 text-xs text-fg hover:border-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-accent">
                    {icon && <GameIcon src={icon} size={24} />}
                    <span className="font-medium [overflow-wrap:anywhere]">{perk}</span>
                    <span className={`font-mono tabular-nums ${bought.length ? "text-accent" : "text-muted"}`} aria-hidden="true">{bought.length}/{limit ?? "?"}</span>
                    <span id={rankId} className="sr-only">{bought.length} of {limit ?? "unknown"} {limit === 1 ? "rank" : "ranks"}</span>
                    {startsTree && <span id={startId} className="text-muted">Start here</span>}
                  </button>
                </div>
              );
            })}
          </div>
          <PerkDetails id={detailId} active={active} art={art} tree={tree} purchases={purchases} planner={planner}
            next={next} canRemove={remaining !== null} onAdd={addRank} onRemove={removeRank}
            onChoice={(entryId) => setChoices({ ...choices, [active.node.id]: entryId })} />
        </>
      )}
    </Card>
  );
}

function PerkDetails({ id, active, art, tree, purchases, planner, next, canRemove, onAdd, onRemove, onChoice }: {
  id: string;
  active: { node: Node; bought: Purchase[]; entry: Node["entries"][number] | undefined; limit: number | null | undefined };
  art?: PerkArt;
  tree: Tree;
  purchases: Purchase[];
  planner: ReturnType<typeof createPlanner>;
  next: ReturnType<ReturnType<typeof createPlanner>["next"]>;
  canRemove: boolean;
  onAdd: () => void;
  onRemove: () => void;
  onChoice: (entryId: number) => void;
}) {
  const { node, bought, entry, limit } = active;
  const name = perkName(node);
  const firstRankIndex = purchases.findIndex(([nodeId]) => nodeId === node.id);
  const beforeFirstRank = firstRankIndex === -1 ? purchases : purchases.slice(0, firstRankIndex);
  const effectEntryId = bought.at(-1)?.[1] ?? entry?.id;
  const tip = effectEntryId === undefined ? undefined : art?.[effectEntryId];
  const rank = Math.max(1, bought.filter(([, entryId]) => entryId === effectEntryId).length);
  const effect = tip?.ranks?.[rank - 1] ?? tip;
  const detailsId = `${id}-requirements`;

  return (
    <div id={id} className="mt-3 space-y-2 border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-cell font-semibold text-fg">{name}</h4>
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label={`Ranks for ${name}`}>
          <button type="button" className={rankButton} aria-label={`Remove rank from ${name}`} aria-describedby={detailsId} disabled={!canRemove}
            onClick={onRemove}>&minus;</button>
          <span className="min-w-8 text-center font-mono text-xs tabular-nums text-fg-2">{bought.length}/{limit ?? "?"}</span>
          <button type="button" className={rankButton} aria-label={`Add rank to ${name}`} aria-describedby={detailsId} disabled={"reason" in next}
            onClick={onAdd}>+</button>
        </div>
      </div>
      {node.kind === "choice" && (
        <select className="max-w-full rounded-control border border-edge bg-canvas p-1 text-meta text-fg" aria-label={`Choice for ${name}`}
          value={entry?.id} disabled={bought.length > 0} onChange={(event) => onChoice(Number(event.currentTarget.value))}>
          {node.entries.map((item) => <option key={item.id} value={item.id}>{item.name ?? "Unnamed perk"}</option>)}
        </select>
      )}
      {effect?.text && (
        <div className="space-y-1 text-cell text-fg-2">
          <TooltipLines lines={effect.text.split("\n").filter(Boolean)} />
          {effect.partial && <p className="text-xs text-muted">Some values are unresolved.</p>}
          <p className="text-xs text-muted">{tip?.label}</p>
        </div>
      )}
      <div id={detailsId} className="space-y-1 text-xs text-muted">
        {"reason" in next && next.reason !== "Maximum ranks reached." && <p>{next.reason}</p>}
        {bought.length > 0 && !canRemove && <p>Remove dependent ranks first.</p>}
        {node.prereqs.some((prereq) => prereq.rule === null) && <p>A prerequisite rule is unknown.</p>}
        {tree.gates.filter((gate) => gate.guards.includes(node.id)).map((gate) => {
          const points = planner.gatePoints(gate, beforeFirstRank);
          const scope = gate.confidence !== "unknown" && gate.counted.every((id) => tree.nodes.some((perk) => perk.id === id))
            ? " in this tree" : "";
          const spend = points === null ? "Points counted are unknown."
            : firstRankIndex === -1 ? `You have ${points}.` : `You had ${points} before the first rank.`;
          return <p key={gate.condId}>{`May need ${gate.amount} points${scope} first (unconfirmed). ${spend}`}</p>;
        })}
      </div>
    </div>
  );
}
