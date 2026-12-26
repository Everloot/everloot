import { useId, type ReactNode } from "react";
import { formatCopper } from "@kb/market";
import Coins from "@/components/ui/Coins";
import { shortDay, utcDay } from "@/lib/time";

/** One scan or day of a market. A null price is a gap in the line. */
export interface HistoryPoint { t: string; min: number | null; median: number | null; p25: number | null; p75: number | null }

const DAY = 86_400_000;

/** Separate runs leave missing scans as gaps rather than inventing a price between them. */
function runsOf(series: HistoryPoint[], first: number, has: (p: HistoryPoint) => boolean): HistoryPoint[][] {
  const groups: HistoryPoint[][] = [];
  let run: HistoryPoint[] = [];
  for (const p of series) {
    if (has(p) && Date.parse(p.t) >= first) run.push(p);
    else if (run.length) { groups.push(run); run = []; }
  }
  if (run.length) groups.push(run);
  return groups;
}

/**
 * The chart's value axis: the full range, unless a value sits far outside the 5th to 95th percentile (beyond half again
 * past either end), when the axis is that percentile range so one spike does not flatten every other day.
 */
function historyAxis(values: number[]): { low: number; high: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]!;
  const p5 = at(0.05), p95 = at(0.95);
  const min = sorted[0]!, max = sorted.at(-1)!;
  return { low: min < p5 / 1.5 ? p5 : min, high: max > p95 * 1.5 ? p95 : max };
}

/**
 * The 30 days of prices up to the last point: minimum dashed, median solid. With a `heading` it is the full-size form:
 * a price scale from zero, day labels, the heading and legend above, and a price past the scale named under it. That
 * form can end on a later day, `until`, so days since the last price are an empty stretch and not left out.
 */
export function HistoryChart({ series, heading, until }: { series: HistoryPoint[]; heading?: ReactNode; until?: string }) {
  const title = useId();
  const points = series.filter((p) => p.min !== null || p.median !== null);
  if (!points.length) return <p className="text-meta text-fg-2">No price history on this market yet.</p>;
  if (heading) return <ScaledChart series={series} last={Math.max(Date.parse(points.at(-1)!.t), until ? Date.parse(until) : 0)} heading={heading} title={title} />;
  const values = points.flatMap((p) => [p.min, p.median, p.p25, p.p75].filter((v): v is number => v !== null));
  const { low, high } = historyAxis(values);
  const last = Date.parse(points.at(-1)!.t), first = last - 30 * 86400000;
  const x = (p: HistoryPoint) => 8 + (Date.parse(p.t) - first) / (last - first) * 984;
  // A value past the axis is drawn on its edge (the stored price is untouched) and its line points get a hollow mark.
  const clamp = (v: number) => Math.min(high, Math.max(low, v));
  const y = (v: number) => high === low ? 70 : 8 + (1 - (clamp(v) - low) / (high - low)) * 124;
  const outside = (v: number | null) => v !== null && (v < low || v > high);
  const clipped = values.filter((v) => v < low || v > high).length;
  const runs = (field: "min" | "median" | "band") => runsOf(series, first, (p) => (field === "band" ? p.p25 !== null && p.p75 !== null : p[field] !== null));
  return <figure className="space-y-2">
    <svg viewBox="0 0 1000 140" preserveAspectRatio="none" role="img" aria-labelledby={title} className="h-36 w-full rounded-card border border-line bg-canvas">
      <title id={title}>AH Ledger minimum and median buyout over 30 days, with the 25th to 75th percentile band</title>
      {runs("band").map((run, i) => <polygon key={`band-${i}`} data-history-band points={[...run.map((p) => `${x(p)},${y(p.p25!)}`), ...[...run].reverse().map((p) => `${x(p)},${y(p.p75!)}`)].join(" ")} className="fill-line" />)}
      {(["min", "median"] as const).map((field) => runs(field).map((run, i) => <g key={`${field}-${i}`}>
        <polyline data-history-line={field} points={run.map((p) => `${x(p)},${y(p[field]!)}`).join(" ")} fill="none" className={field === "min" ? "stroke-fg-2" : "stroke-accent"} strokeWidth="2" strokeDasharray={field === "min" ? "6 4" : undefined} vectorEffect="non-scaling-stroke" />
        {run.length === 1 && <circle cx={x(run[0])} cy={y(run[0][field]!)} r="3" className={field === "min" ? "fill-fg-2" : "fill-accent"} />}
        {run.filter((p) => outside(p[field])).map((p) => <circle key={p.t} data-history-clipped cx={x(p)} cy={y(p[field]!)} r="4" className="fill-canvas stroke-warning" strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
      </g>))}
    </svg>
    <figcaption className="flex flex-wrap justify-between gap-2 text-meta text-fg-2">
      <span>{utcDay(new Date(first).toISOString())} to {utcDay(points.at(-1)!.t)} · dashed: minimum · solid: median · band: p25–p75</span>
      <span><Coins copper={low} /> to <Coins copper={high} /></span>
      {clipped > 0 && <span className="w-full">{clipped} {clipped === 1 ? "value lies" : "values lie"} beyond the axis, drawn on its edge (a hollow dot on a line) so one outlier does not flatten the rest.</span>}
    </figcaption>
  </figure>;
}

const LINES = [
  { field: "median", label: "Typical", stroke: "stroke-accent", dot: "bg-accent", dash: undefined },
  { field: "min", label: "Lowest buyout", stroke: "stroke-fg-2", dot: "bg-fg-2", dash: "4 3" },
] as const;

/** A whole-copper step, four of which reach `high`: 1, 2, 2.5 or 5 times a power of ten, so labels read 25c, 50c, 75c, 1s. */
export function scaleStep(high: number): number {
  const least = Math.max(1, high / 4), power = 10 ** Math.floor(Math.log10(least));
  return [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= least && Number.isInteger(n))!;
}

/**
 * The highest price the full-size chart is scaled for. A day far above the rest (past four times what three days in four
 * stay under) is left to its hollow dot. Days are counted, not prices: a stray day moves both lines at once, and with
 * few days stored it would pass for a normal one. One or two days have no rest to stand out from.
 */
export function scaleHigh(days: number[]): number {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length < 3) return sorted.at(-1)!;
  const usual = sorted[Math.floor(0.75 * (sorted.length - 1))]!;
  return sorted.filter((day) => day <= usual * 4).at(-1)!;
}

/** "1s", not "1s 0c": a scale's round price. */
const scaleText = (copper: number) => formatCopper(copper).replace(/ 0c$/, "").replace(/ 0s$/, "");

function ScaledChart({ series, last, heading, title }: { series: HistoryPoint[]; last: number; heading: ReactNode; title: string }) {
  const first = last - 30 * DAY;
  const shown = series.filter((p) => Date.parse(p.t) >= first);
  const days = shown.map((p) => Math.max(p.min ?? 0, p.median ?? 0)).filter((high) => high > 0);
  const step = scaleStep(scaleHigh(days.length ? days : [0]));
  const top = step * 4;
  const x = (p: HistoryPoint) => (Date.parse(p.t) - first) / (last - first) * 100;
  const y = (v: number) => (1 - Math.min(v, top) / top) * 100;
  const at = (p: HistoryPoint, v: number) => ({ left: `${x(p)}%`, top: `${y(v)}%` });
  // A price past the scale sits on its top edge as a hollow dot, with its real value in words below.
  const above = LINES.flatMap(({ field, label }) => shown.filter((p) => p[field] !== null && p[field]! > top).map((p) => ({ p, field, label, value: p[field]! })));
  return <figure className="flex h-full min-w-0 flex-col gap-4">
    <figcaption className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">{heading}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-fg-2">
        {LINES.map((line) => <span key={line.field} className="inline-flex items-center gap-2">
          <svg aria-hidden="true" viewBox="0 0 20 2" className="h-0.5 w-5"><path d="M0 1H20" className={line.stroke} strokeWidth="2" strokeDasharray={line.dash} /></svg>{line.label}
        </span>)}
      </div>
    </figcaption>
    <div className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[1fr_auto] gap-x-3 gap-y-2 font-mono text-xs tabular-nums text-muted">
      <div aria-hidden="true" className="flex min-h-48 flex-col justify-between text-right">
        {[4, 3, 2, 1, 0].map((n) => <span key={n} data-history-tick className="flex h-0 items-center justify-end">{scaleText(step * n)}</span>)}
      </div>
      <div className="relative">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-labelledby={title} className="absolute inset-0 h-full w-full overflow-visible">
          <title id={title}>{`Typical price and lowest buyout per day, ${utcDay(new Date(first).toISOString())} to ${utcDay(new Date(last).toISOString())}`}</title>
          {[0, 25, 50, 75, 100].map((line) => <path key={line} d={`M0 ${line}H100`} className="stroke-line" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
          {LINES.map(({ field, stroke, dash }) => runsOf(series, first, (p) => p[field] !== null).map((run) => (
            <polyline key={`${field}-${run[0]!.t}`} data-history-line={field} points={run.map((p) => `${x(p)},${y(p[field]!)}`).join(" ")} fill="none" className={stroke} strokeWidth="2" strokeDasharray={dash} vectorEffect="non-scaling-stroke" />
          )))}
        </svg>
        {/* Dots are boxes, not circles in the stretched drawing, so they stay round. */}
        {LINES.map(({ field, dot }) => runsOf(series, first, (p) => p[field] !== null).filter((run) => run.length === 1).map(([p]) => (
          <span key={`${field}-${p!.t}`} aria-hidden="true" data-history-dot={field} style={at(p!, p![field]!)} className={`absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${dot}`} />
        )))}
        {above.map(({ p, field, value }) => <span key={`${field}-${p.t}`} aria-hidden="true" data-history-clipped style={at(p, value)} className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-warning bg-panel" />)}
      </div>
      <div aria-hidden="true" className="col-start-2 flex justify-between">
        {[0, 10, 20, 30].map((n) => <span key={n}>{shortDay(new Date(first + n * DAY).toISOString())}</span>)}
      </div>
    </div>
    {above.length > 0 && <ul className="space-y-1 text-meta text-warning">
      {above.map(({ p, field, label, value }) => <li key={`${field}-${p.t}`} className="flex items-center gap-2">
        <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-warning" />
        <span>{shortDay(p.t)}: {label === "Typical" ? "typical" : "lowest buyout"} {formatCopper(value)}, above the chart</span>
      </li>)}
    </ul>}
  </figure>;
}
