import Link from "@/components/Link";
import { Container } from "@/components/ui";
import Coins from "@/components/ui/Coins";
import JsonLd from "@/components/JsonLd";
import { webApplicationJsonLd } from "@/lib/jsonld";
import { percent } from "@/lib/auction-house";
import { reportHeadline, reportHref, REPORT_PATH, reportRegion, reportRuleset, reportTime, type AuctionReport } from "@/lib/auction-report";
import { scanDayText } from "@/lib/auction-house";
import { Illustrated, ReportGoods, ReportItem, reportPlace, reportRealms, sharedPlace, type ReportArt } from "./goods";
import { utcDay } from "@/lib/time";
const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const n = (v: number) => v.toLocaleString("en-US");
const dayNumber = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);
/**
 * `now` is given on the latest report's page only: there a report older than yesterday's says no newer one exists.
 * `art` is the goods' icons, still being read: the lists show without them until they arrive.
 */
export function ReportView({ report: r, dates = [], now, art }: { report: AuctionReport | null; dates?: string[]; now?: Date; art?: Promise<ReportArt> }) {
 if (!r) return <Container><h1 className="text-3xl font-semibold">Daily auction report</h1><p className="mt-4 text-muted">No completed daily report is available yet.</p></Container>;
 const blocks = [["Top risers", r.risers], ["Top fallers", r.fallers], ["Most-listed goods", r.mostListed]] as const;
 const biggestUp = r.risers.slice().sort((a,b) => b.change!-a.change!)[0];
 const biggestDown = r.fallers.slice().sort((a,b) => a.change!-b.change!)[0];
 const headline = reportHeadline(r);
 const stale = now && dayNumber(r.date) < dayNumber(now.toISOString().slice(0, 10)) - 1;
 const place = sharedPlace(r);
 const realms = reportRealms(r);
 const at = (g: Parameters<typeof reportPlace>[0]) => place ? "" : ` · ${reportPlace(g, realms)}`;
 return <Container className="space-y-8">
  <JsonLd data={webApplicationJsonLd({ name: `Daily auction report · ${r.date}`, path: reportHref(r.date), description: headline })} />
  <header className="space-y-3"><Link href="/tools/auctions" className={link}>Auction House</Link><h1 className="text-3xl font-semibold">Daily auction report · {utcDay(r.date)}</h1><p className="text-xl">{headline}</p>{stale && <p className="text-fg-2" data-report-stale>No newer report: no scans since {scanDayText(r.date)}.</p>}<p className="text-muted">Listed (asking) prices from scans, not sales. Completed UTC day; coverage is limited to the houses below.</p><p className="text-muted">Data time: {r.scannedThrough ? reportTime(r.scannedThrough) : `${r.date} UTC; exact scan time not retained`}. Scan coverage as received by {reportTime(r.publishedAt)}. The UTC day has ended; collection is not exhaustive. Later uploads are excluded from this frozen report.</p></header>
  <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[["Houses covered", n(r.houses.length)], ["Goods tracked", n(r.goods)], ...(r.risers[0] ? [["Biggest riser", `${biggestUp!.name} ${percent(biggestUp!.change!)}${at(biggestUp!)}`]] : []), ...(r.fallers[0] ? [["Biggest faller", `${biggestDown!.name} ${percent(biggestDown!.change!)}${at(biggestDown!)}`]] : [])].map(([label,value]) => <div key={label} className="rounded-card border border-edge bg-panel p-4"><dt className="text-muted">{label}</dt><dd className="mt-2 text-lg font-semibold">{value}</dd></div>)}</dl>
  <p><a href={`${reportHref(r.date)}/card.png`} className={link} download>Download report PNG (1200 × 1800)</a>{" · "}<Link href={`${REPORT_PATH}/feed.xml`} className={link}>RSS feed</Link></p>
  {place && <p className="text-fg-2" data-report-place>Every item below: {place}.</p>}
  {blocks.map(([title, rows]) => rows.length > 0 && <section key={title} className="space-y-3"><h2 className="text-2xl font-semibold">{title}</h2><Illustrated art={art}>{(a) => <ReportGoods title={title} rows={rows} moves={title !== "Most-listed goods"} realms={place ? null : realms} art={a} />}</Illustrated></section>)}
  {r.categories.length > 0 && <section className="space-y-3"><h2 className="text-2xl font-semibold">Category movement</h2><p className="text-muted">Game-file trade-goods categories; counts are comparable item-house prices, so a good may count once per house.</p><ul>{r.categories.map(c => <li key={c.name}>{c.name}: {n(c.down)} fell, {n(c.up)} rose, {n(c.total-c.down-c.up)} unchanged ({n(c.total)} compared).</li>)}</ul></section>}
  {r.spreads.length > 0 && <section className="space-y-3"><h2 className="text-2xl font-semibold">Cross-house spreads</h2><p className="text-muted">Same good, same UTC day, same region and ruleset. Scans may be hours apart; these are daily market asking prices, not guaranteed trades.</p><ul className="space-y-3">{r.spreads.map(s => <li key={`${s.region}|${s.ruleset}|${s.itemId}`}><Illustrated art={art}>{(a) => <ReportItem good={s} art={a} />}</Illustrated> · {reportRegion(s.region)} · {reportRuleset(s.ruleset)}<p><Coins copper={s.cheapest} /> ({s.cheapHouse}) to <Coins copper={s.dearest} /> ({s.dearHouse})</p></li>)}</ul></section>}
  <section className="space-y-3"><h2 className="text-2xl font-semibold">Coverage and method</h2><p className="text-muted">Daily market asking prices use the existing public market rollup. Movers compare the same house with the previous UTC day. The old price is the previous UTC day&apos;s, worked back from the new price and its change; &quot;about&quot; marks one that cannot be worked back exactly. Thin days and outlier prices are excluded from movers and spreads. Category claims need at least three comparable item-house prices. Listing counts are median scan counts, not totals sold; older days may have no retained count. Missing sections have insufficient comparable data. Names and categories from game files are unconfirmed in game unless confirmed by players.</p>{r.includesOwnScans && <p className="text-muted">Includes Everloot&apos;s own scans: some public days have fewer than three reporters.</p>}<ul className="text-sm text-muted">{r.houses.map(h => <li key={h}>{h}</li>)}</ul></section>
  {dates.length > 0 && <nav aria-label="Past daily reports"><h2 className="text-2xl font-semibold">Past reports</h2><ul className="mt-3 space-y-2">{dates.map(d => <li key={d}><Link href={reportHref(d)} className={link}>{d}</Link></li>)}</ul></nav>}
 </Container>;
}
