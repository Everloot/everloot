import Link from "@/components/Link";
import { Card, DataTable, SectionHeading, type Column } from "@/components/ui";
import Coins from "@/components/ui/Coins";
import { signInPath } from "@/lib/auth/return-to";
import { listLinks, type OwnLink } from "@/lib/character-links-store";
import { privateSyncOn } from "@/lib/private-sync";
import { realmLabel } from "@/lib/realms";
import { ownCharacterFacts } from "@/lib/private-sync-store";
import { getUser } from "@/lib/supabase/server";
import { utcStamp } from "@/lib/time";

const SETTINGS = "/settings#linked-characters";
const STATUS = {
  frozen: "Link frozen",
  off: "Gold sync off",
  waiting: "Waiting for Desktop sync",
  unreadable: "Gold data unavailable",
} as const;
type GoldRow = Pick<OwnLink, "id" | "name" | "realm"> & (
  | { status: keyof typeof STATUS }
  | { status: "synced"; capturedAt: string; acquired: number | null; peak: number | null }
);
type Ledger = { state: "signed-out" } | { state: "disabled" } | { state: "unavailable" } | { state: "signed-in"; rows: GoldRow[] };

function money(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export async function readGoldLedger(): Promise<Ledger> {
  if (!privateSyncOn()) return { state: "disabled" };
  try {
    const user = await getUser();
    if (!user) return { state: "signed-out" };
    const links = await listLinks(user.id);
    const rows = await Promise.all(links.map(async ({ id, name, realm, status }): Promise<GoldRow> => {
      const row = { id, name, realm };
      if (status === "frozen") return { ...row, status };
      try {
        const gold = (await ownCharacterFacts(user.id, id)).find(fact => fact.category === "gold");
        if (!gold?.consented) return { ...row, status: "off" };
        if (!gold.fact) return { ...row, status: "waiting" };
        const stats = gold.fact.data.stats;
        if (!stats || typeof stats !== "object") return { ...row, status: "unreadable" };
        const acquired = money("328" in stats ? stats["328"] : null), peak = money("334" in stats ? stats["334"] : null);
        if (acquired === null && peak === null) return { ...row, status: "unreadable" };
        return { ...row, status: "synced", acquired, peak, capturedAt: gold.fact.capturedAt };
      } catch {
        return { ...row, status: "unreadable" };
      }
    }));
    return { state: "signed-in", rows };
  } catch {
    return { state: "unavailable" };
  }
}

const notReported = <span className="text-fg-2">—</span>;
const displayMoney = (copper: number | null) => copper === null ? notReported : <Coins copper={copper} />;
const statusText = (row: GoldRow) => row.status === "synced"
  ? <time dateTime={row.capturedAt}>{utcStamp(row.capturedAt)}</time> : STATUS[row.status];

export default function SyncedGold({ ledger }: { ledger: Ledger }) {
  if (ledger.state === "disabled") return null;
  if (ledger.state === "unavailable") return <Card><p role="status" className="text-fg-2">Your synced gold could not be read. Try again in a moment.</p></Card>;
  if (ledger.state === "signed-out") return <Card as="section" aria-labelledby="synced-gold" className="space-y-3">
    <h2 id="synced-gold" className="text-lg font-semibold">Your characters’ gold</h2>
    <p className="text-sm text-fg-2">Link your characters and enable Gold sync. The Desktop App brings their lifetime gold here after you log out or reload the game.</p>
    <Link href={signInPath("/tools/gold-ledger")} className="btn btn-primary">Sign in to see your gold</Link>
  </Card>;
  const { rows } = ledger;
  const synced = rows.filter(row => row.status === "synced");
  const acquired = synced.flatMap(row => row.acquired === null ? [] : [row.acquired]);
  const peaks = synced.flatMap(row => row.peak === null ? [] : [row.peak]);
  const largest = Math.max(1, ...acquired);
  const columns: Column<GoldRow>[] = [
    { key: "character", header: "Character", cell: row => <><span className="font-medium">{row.name}</span><span className="block text-meta text-fg-2" title={row.realm}>{realmLabel(row.realm)}</span></> },
    { key: "acquired", header: "Lifetime acquired", numeric: true, cell: row => row.status === "synced" && row.acquired !== null ? <>
      {displayMoney(row.acquired)}
      {acquired.length > 1 && <span aria-hidden="true" className="ml-auto mt-1 block h-1 w-20 rounded-full bg-line"><span className="block h-full rounded-full bg-accent" style={{ width: `${row.acquired / largest * 100}%` }} /></span>}
    </> : notReported },
    { key: "peak", header: "Most ever held", numeric: true, cell: row => row.status === "synced" ? displayMoney(row.peak) : notReported },
    { key: "sync", header: "Gold sync", cell: row => <span className="text-sm text-fg-2">{statusText(row)}</span> },
  ];

  return <section aria-labelledby="synced-gold" className="space-y-3">
    <SectionHeading id="synced-gold" note={rows.length ? `${synced.length} of ${rows.length} linked characters with gold data` : undefined}
      action={<Link href={SETTINGS} className="btn">Manage Gold sync</Link>}>Your characters’ gold</SectionHeading>
    {synced.length > 0 && <Card padding="sm">
      <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-fg-2">Total gold acquired</dt>
          <dd className="mt-1 text-xl font-semibold">{displayMoney(acquired.length ? acquired.reduce((total, amount) => total + amount, 0) : null)}</dd>
          <dd className="text-meta text-fg-2">Reported by {acquired.length} of {rows.length} linked characters</dd>
        </div>
        <div>
          <dt className="text-sm text-fg-2">Most gold ever held by one character</dt>
          <dd className="mt-1 text-xl font-semibold">{displayMoney(peaks.length ? Math.max(...peaks) : null)}</dd>
          <dd className="text-meta text-fg-2">Reported by {peaks.length} of {rows.length} linked characters</dd>
        </div>
      </dl>
    </Card>}
    {rows.length > 0 ? <Card padding="none">
      <DataTable dense stickyHeader={false} caption="Synced lifetime gold by character" columns={columns} rows={rows} rowKey={row => row.id}
        meta={row => <div className="flex flex-wrap gap-x-3 gap-y-1 text-meta">
          {row.status === "synced" && <><span>Acquired {displayMoney(row.acquired)}</span><span>Peak {displayMoney(row.peak)}</span></>}
          <span>{statusText(row)}</span>
        </div>} />
    </Card>
      : <Card padding="sm"><p className="text-sm text-fg-2">Link a character in Settings to see its lifetime gold here.</p></Card>}
    {rows.length > synced.length && <p className="text-sm text-fg-2">For a linked character, enable Gold sync, then log out or reload with the Desktop App running.</p>}
    {synced.length > 0 && <p className="text-sm text-fg-2">This is your private account view of lifetime statistics. Use a local ledger file for current balances and daily activity.</p>}
  </section>;
}
