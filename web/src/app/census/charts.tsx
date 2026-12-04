"use client";

import { useState } from "react";
import Link from "@/components/Link";
import { CLASS_BG, classColour, type ClassName } from "@/components/ui/class-colour";
import { HIDDEN_LABEL, type CensusCount } from "@kb/census";
import type { CensusIcons } from "@/lib/census-media";
import { axisStep } from "@/lib/chart-axis";
import { useMeasuredWidth } from "@/lib/use-measured-width";

const number = (n: number) => n.toLocaleString("en-US");
const value = (n: CensusCount) => n === null ? HIDDEN_LABEL : number(n);
const factionColour = (f: string) => f === "Alliance" ? "bg-faction-alliance" : "bg-faction-horde";
type ChartRow = { key: string; label: string; count: CensusCount; faction?: string; icon?: string; href?: string };
const rowLink = "underline decoration-edge underline-offset-4 hover:decoration-fg";

/** The name is always present, including when media is unknown or fails to load. */
export function IconName({ label, url }: { label: string; url?: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="inline-flex items-center gap-2">
    {url && !failed && (
      // The media endpoint owns these URLs; render them directly and keep the name on failure.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={`${label} icon`} width={24} height={24} loading="lazy" className="h-6 w-6 rounded-control" onError={() => setFailed(true)} />
    )}
    <span>{label}</span>
  </span>;
}

export function Bars({ title, rows, byClass = false, icons = {} }: { title: string; rows: ChartRow[]; byClass?: boolean; icons?: CensusIcons }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.count === null ? [] : [r.count]));
  return <div aria-label={`${title} bar chart`} className="mb-4 space-y-1">
    {rows.map((r) => <div key={r.key} title={`${r.label}: ${value(r.count)}`} className="grid min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-line py-2 text-sm text-fg last:border-b-0">
      <span className="flex min-w-0 items-center gap-2 break-words">
        {r.faction && <span aria-hidden="true" className={`h-2 w-2 shrink-0 ${factionColour(r.faction)}`} />}
        {r.href ? <Link href={r.href} className={rowLink}><IconName label={r.label} url={icons[r.icon ?? ""]} /></Link> : <IconName label={r.label} url={icons[r.icon ?? ""]} />}
      </span>
      <span className={r.count === null ? "max-w-24 text-right text-meta text-fg-2" : "font-mono tabular-nums text-fg"}>{value(r.count)}</span>
      {r.count !== null && <div className="col-span-2 rounded-full bg-canvas" aria-hidden="true">
        <div data-bar={r.label} className={`h-1 rounded-full ${byClass ? classColour(CLASS_BG, r.label) : "bg-fg-2"}`} style={{ width: `${r.count / max * 100}%` }} />
      </div>}
    </div>)}
  </div>;
}

export function Factions({ rows, total }: { rows: ChartRow[]; total: CensusCount }) {
  // Never infer a missing side, nor stretch a known side to 100%.
  const complete = total !== null && total > 0 && rows.every((r) => r.count !== null);
  const share = (r: ChartRow) => complete ? `${Math.round(r.count! / total! * 100)}%` : HIDDEN_LABEL;
  return <div className="mb-6 space-y-4">
    <ul aria-label="Faction legend" className="flex flex-wrap gap-6 text-sm text-fg">
      {rows.map((r) => <li key={r.key} className="flex items-center gap-2"><span aria-hidden="true" className={`h-3 w-3 ${factionColour(r.label)}`} />
        <span>{r.href ? <Link href={r.href} className={rowLink}>{r.label}</Link> : r.label}: {value(r.count)} · {share(r)}</span>
      </li>)}
    </ul>
    {complete && <div aria-label="Faction split" className="flex h-6 gap-[2px] overflow-hidden rounded-control bg-panel">
      {rows.map((r) => <div key={r.key} tabIndex={0} title={`${r.label}: ${value(r.count)} · ${share(r)}`} aria-label={`${r.label}: ${share(r)}`} className={`min-w-0 ${factionColour(r.label)}`} style={{ flexGrow: r.count!, flexBasis: 0 }} />)}
    </div>}
  </div>;
}

/** A shared scale across both factions, with a stronger class tint for higher counts. */
const HEAT_OPACITY = [0.1, 0.16, 0.22, 0.28, 0.34];
export function HeatCell({ label, classToken, count, max }: { label: string; classToken: Uppercase<ClassName>; count: number; max: number }) {
  const step = Math.min(4, Math.floor(count / Math.max(1, max) * 5));
  const backgroundColor = `rgb(var(--class-${classToken.toLowerCase()}) / ${HEAT_OPACITY[step]})`;
  return <span tabIndex={0} title={`${label}: ${number(count)}`} className="flex min-h-10 min-w-12 items-center justify-end rounded-control px-2 text-fg" style={{ backgroundColor }}>{number(count)}</span>;
}

/**
 * Characters each UTC day. `partial`: the day still being counted (today), drawn dashed with a hollow point and labelled
 * "so far", so its lower count does not read as a drop. Drawn at the width it is given, one unit a CSS pixel, so its labels
 * keep their size on a phone instead of shrinking with the picture; 720 until the width is measured.
 */
export function DailyChart({ days, partial }: { days: { day: string; count: CensusCount }[]; partial?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [box, width] = useMeasuredWidth();
  const step = axisStep(Math.max(...days.flatMap((d) => d.count === null ? [] : [d.count])));
  const top = step * 2;
  const plot = width - 120;
  const x = (i: number) => 64 + i / Math.max(1, days.length - 1) * plot;
  const targetWidth = plot / Math.max(1, days.length - 1);
  const y = (n: number) => 180 - n / top * 156;
  const last = days.length - 1;
  const open = partial !== undefined && days[last]?.day === partial ? last : -1;
  const dayLabel = (i: number) => `${days[i].day}${i === open ? " so far" : ""}`;
  const path = days.map((d, i) => d.count === null || i === open ? "" : `${i && days[i - 1].count !== null ? "L" : "M"}${x(i)},${y(d.count)}`).join(" ");
  const before = open > 0 ? days[open - 1].count : null;
  const tail = open > 0 && before !== null && days[open].count !== null ? `M${x(open - 1)},${y(before)} L${x(open)},${y(days[open].count!)}` : null;
  if (!days.some((d) => d.count !== null)) return <p aria-label="Daily characters line chart" className="mb-6 text-muted">{HIDDEN_LABEL}</p>;
  return <div ref={box} className="relative mb-6" onMouseLeave={() => setActive(null)}>
    <svg viewBox={`0 0 ${width} 224`} width={width} height="224" role="img" aria-label="Daily characters line chart" className="block max-w-full">
      {[0, step, top].map((n) => <g key={n}><line x1="64" x2={64 + plot} y1={y(n)} y2={y(n)} className="stroke-line" /><text x="56" y={y(n) + 4} textAnchor="end" className="fill-muted text-xs">{number(n)}</text></g>)}
      <path d={path} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" className="stroke-accent" />
      {tail && <path d={tail} strokeDasharray="4 4" fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" className="stroke-accent" />}
      {days.map((d, i) => <g key={d.day}>
        {(i === 0 || i === last) && <text x={x(i)} y="212" textAnchor={i === open && i > 0 ? "end" : "middle"} className="fill-muted text-xs">{d.day.slice(5)}{i === open ? " (so far)" : ""}</text>}
        {d.count !== null && (i === open
          ? <circle data-point={d.day} data-partial cx={x(i)} cy={y(d.count)} r="4" strokeWidth="2" vectorEffect="non-scaling-stroke" className="fill-panel stroke-accent" />
          : <circle data-point={d.day} cx={x(i)} cy={y(d.count)} r="0.5" strokeWidth="8" vectorEffect="non-scaling-stroke" className="fill-accent stroke-accent" />)}
      </g>)}
      {active !== null && <line data-crosshair x1={x(active)} x2={x(active)} y1="24" y2="180" className="stroke-muted" strokeDasharray="4 4" />}
      {days.map((d, i) => {
        const label = `${dayLabel(i)}: ${value(d.count)}`;
        return <rect key={d.day} x={Math.max(64, x(i) - targetWidth / 2)} y="16" width={days.length === 1 ? plot : i === 0 || i === days.length - 1 ? targetWidth / 2 : targetWidth} height="176" fill="transparent" tabIndex={0} role="button" aria-label={label} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}><title>{label}</title></rect>;
      })}
    </svg>
    {active !== null && <div role="tooltip" className="absolute right-2 top-0 rounded-control border border-edge bg-panel px-3 py-2 text-sm text-fg">{dayLabel(active)}: {value(days[active].count)}</div>}
  </div>;
}
