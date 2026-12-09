import type { Metadata } from "next";
import { formatCopper, itemMarket, marketHouses } from "@kb/market";
import Link from "@/components/Link";
import { Card, Container, DataTable, Input, PageHeader, SectionHeading, type Column } from "@/components/ui";
import { HOUSES, houseSlug, realmForSlug, realmSlug, scanDayText } from "@/lib/auction-house";
import { trailFor } from "@/lib/breadcrumbs";
import { STALE_DAYS } from "@/lib/crafting-profit";
import { pageMetadata } from "@/lib/seo";
import { uploadStore } from "@/lib/upload-store";
import { realmHouseHref, realmHouseParams } from "../../auctions/RealmHousePicker";
import { STACKED_SELECT_CLASS } from "../controls";

export const dynamic = "force-dynamic";
const PATH = "/tools/professions/delivery-cost";
const LEDE = "Compare the cost of filling a Waylaid Crate or completing a Craftsman's Writ.";
const BUNDLES = [1, 2, 3, 4];
const EARTHLY_EXPERT_HERBS_CRATE = "248690";
// Fill spell 1247434 in Forever client build 1.60.1.71309 lists four separate alternatives.
const EARTHLY_EXPERT_HERBS_BUNDLES = [
  { item: "3357", quantity: "20", name: "Liferoot" },
  { item: "3818", quantity: "10", name: "Fadeleaf" },
  { item: "3821", quantity: "10", name: "Goldthorn" },
  { item: "3358", quantity: "10", name: "Khadgar's Whisker" },
];
const CRATE_EXAMPLE = {
  entryItem: EARTHLY_EXPERT_HERBS_CRATE,
  ...Object.fromEntries(EARTHLY_EXPERT_HERBS_BUNDLES.flatMap(({ item, quantity }, index) => [
    [`item${index + 1}`, item], [`quantity${index + 1}`, quantity],
  ])),
};

export const metadata: Metadata = pageMetadata({ title: "WoW Forever Delivery Cost", description: LEDE, path: PATH });

type Search = Record<string, string | string[] | undefined>;
type Price = { copper: number | null; basis: string };
type Result = { option: number; itemLabel: string | null; cost: number | null; net: number | null; perFavor: number | null; price: Price };

const first = (value: Search[string]) => (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 40) ?? "";
const integer = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : null;
const positive = (value: string) => integer(value) || null;
const signedCopper = (value: number | null) => value === null ? "Unknown" : `${value < 0 ? "−" : ""}${formatCopper(Math.abs(value))}`;

function NumberField({ name, label, search }: {
  name: string; label: string; search: Search;
}) {
  return <label className="grid min-w-0 gap-1 text-cell text-fg-2">
    {label}
    <Input name={name} inputMode="numeric" pattern="[0-9]{1,9}" maxLength={9} defaultValue={first(search[name])} />
  </label>;
}

function quote(
  manual: string, itemId: number | null, lookup: (id: number) => Price,
): Price {
  if (manual) return { copper: integer(manual), basis: "Your price" };
  return itemId === null ? { copper: null, basis: "No unit price entered" } : lookup(itemId);
}

export default async function DeliveryCostPage({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const { realm, house } = realmHouseParams(search);
  const calculated = first(search.calculate) === "1";
  const now = new Date();
  const state = (await uploadStore.loadMarket().catch(() => null))?.state ?? null;
  const realms = new Map<string, string>();
  if (state) {
    for (const name of Object.keys(marketHouses(state, now)).sort()) {
      const slug = realmSlug(name);
      realms.set(slug, realms.has(slug) ? realmForSlug(state, now, slug)?.name ?? name : name);
    }
  }
  const market = state && realm && house && calculated ? realmForSlug(state, now, realm) : null;
  const lookup = (id: number): Price => {
    if (!state || !market || !house) return { copper: null, basis: "No market selected or available" };
    const { value } = itemMarket(state, market.key, id, now, house);
    if (value?.ageDays !== undefined && value.ageDays > STALE_DAYS) {
      return { copper: null, basis: `Stale market quote · ${scanDayText(value.day)}` };
    }
    if (value == null || value.market === null) return { copper: null, basis: "No market value" };
    return { copper: Math.round(value.market), basis: `Everloot market value · ${scanDayText(value.day)}` };
  };

  const entryItem = first(search.entryItem);
  const isCrateExample = entryItem === EARTHLY_EXPERT_HERBS_CRATE;
  const entry = quote(first(search.entry), positive(entryItem), lookup);
  const payout = integer(first(search.payout));
  const favor = positive(first(search.favor));
  const options = BUNDLES.map((option) => {
    const item = first(search[`item${option}`]);
    const name = isCrateExample ? EARTHLY_EXPERT_HERBS_BUNDLES.find((bundle) => bundle.item === item)?.name : undefined;
    return { option, item, name, quantity: first(search[`quantity${option}`]), unit: first(search[`unit${option}`]) };
  });
  const bundles = options.filter(({ item, quantity, unit }) => item || quantity || unit);
  const invalid = [first(search.entry), first(search.payout), first(search.favor), ...bundles.map((b) => b.unit)].some((v) => v && integer(v) === null)
    || [first(search.entryItem), ...bundles.map((b) => b.item)].some((v) => v && positive(v) === null)
    || bundles.some((b) => positive(b.quantity) === null);

  const rows: Result[] = calculated && !invalid ? bundles.map((b) => {
    const item = positive(b.item);
    const quantity = positive(b.quantity)!;
    const price = quote(b.unit, item, lookup);
    const total = entry.copper === null || price.copper === null ? null : entry.copper + quantity * price.copper;
    const cost = Number.isSafeInteger(total) ? total : null;
    const net = cost === null || payout === null ? null : cost - payout;
    const itemLabel = b.name ?? (item === null ? null : `Item ${item}`);
    return { option: b.option, itemLabel, price, cost, net, perFavor: net === null || favor === null ? null : Math.round(net / favor) };
  }) : [];
  const lowest = rows.length > 1 && rows.every((r) => r.cost !== null) ? Math.min(...rows.map((r) => r.cost!)) : null;
  const columns: Column<Result>[] = [
    { key: "bundle", header: "Option", cell: (r) => <div>
      Bundle {r.option}{r.itemLabel === null ? "" : ` · ${r.itemLabel}`}
      {lowest !== null && r.cost === lowest && <div className="text-meta text-accent">Lowest complete cost</div>}
    </div> },
    { key: "unit", header: "Material unit price", cell: (r) => <div>
      {signedCopper(r.price.copper)} <span className="block text-meta text-muted">{r.price.basis}</span>
    </div> },
    { key: "cost", header: "Total cost", numeric: true, cell: (r) => signedCopper(r.cost) },
    { key: "net", header: "Cost after reward", numeric: true, cell: (r) => signedCopper(r.net) },
    { key: "favor", header: "Net per Favor", numeric: true, cell: (r) => signedCopper(r.perFavor) },
  ];

  return <Container width="data">
    <PageHeader title="Delivery cost" lede={LEDE} trail={trailFor(PATH)!} />
    <Card className="mb-6">
      <form action={`${PATH}#delivery-result`} method="get" className="space-y-5">
        <input type="hidden" name="calculate" value="1" />
        <p className="text-sm">
          <Link href={realmHouseHref(PATH, CRATE_EXAMPLE, realm, house)} prefetch={false} className="text-fg underline underline-offset-4">Load Earthly Expert Herbs crate example</Link>
        </p>
        <div className="space-y-2">
          <SectionHeading as="h2">Prices</SectionHeading>
          <p className="text-sm text-fg-2">Enter prices in copper (1 silver = 100 copper). Enter 0 for anything you already have. Leave a price blank to use a recent Everloot market value for its item ID.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-cell text-fg-2">Realm
              <select name="realm" className={STACKED_SELECT_CLASS} defaultValue={realm ?? ""}>
                <option value="">Choose a realm</option>
                {realm && !realms.has(realm) && <option value={realm}>Selected realm unavailable</option>}
                {[...realms].map(([slug, name]) => <option key={slug} value={slug}>{name}</option>)}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-cell text-fg-2">Auction house
              <select name="house" className={STACKED_SELECT_CLASS} defaultValue={house ? houseSlug(house) : ""}>
                <option value="">Choose a house</option>
                {HOUSES.map((h) => <option key={h} value={houseSlug(h)}>{h}</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <NumberField name="entryItem" label="Empty crate or writ item ID" search={search} />
          <NumberField name="entry" label="Empty crate or writ price" search={search} />
          <NumberField name="payout" label="Coin reward" search={search} />
          <NumberField name="favor" label="Merchant’s Favor earned" search={search} />
        </div>
        <div className="space-y-3">
          <SectionHeading as="h2">Material bundles</SectionHeading>
          <p className="text-sm text-fg-2">Enter one row per alternative. For a bundle with several materials, enter their total price and set the quantity to 1.</p>
          {isCrateExample && <p className="text-sm text-fg-2">Choose one bundle for the Earthly Expert Herbs crate. The example quantities come from Forever client build 1.60.1.71309. Enter the reward from your turn-in if known.</p>}
          {options.map(({ option, name }) => <fieldset key={option} className="grid gap-3 border-t border-line pt-3 sm:grid-cols-3">
            <legend className="pr-2 text-control text-fg">Bundle {option}{name ? ` · ${name}` : ""}</legend>
            <NumberField name={`item${option}`} label="Material item ID" search={search} />
            <NumberField name={`quantity${option}`} label="Quantity" search={search} />
            <NumberField name={`unit${option}`} label="Price per unit" search={search} />
          </fieldset>)}
        </div>
        <button type="submit" className="btn btn-primary">Calculate costs</button>
      </form>
    </Card>
    {calculated && <div id="delivery-result" className="scroll-mt-24">
      {invalid && <p role="alert" className="text-sm text-warning">Enter whole copper amounts and Favor, and positive item IDs and quantities. Leave an unknown reward or price blank.</p>}
      {!invalid && !bundles.length && <p role="status" className="text-sm text-fg-2">Enter at least one material bundle.</p>}
      {rows.length > 0 && <section aria-labelledby="delivery-estimate" className="space-y-3">
        <SectionHeading id="delivery-estimate">Estimated totals</SectionHeading>
        <p className="text-sm text-fg-2">Empty crate or writ · {signedCopper(entry.copper)} · {entry.basis}</p>
        {market && house && <p className="text-sm text-fg-2">Using {market.name} · {house}</p>}
        <DataTable caption="Estimated cost by material bundle" columns={columns} rows={rows} rowKey={(r) => String(r.option)} />
      </section>}
    </div>}
  </Container>;
}
