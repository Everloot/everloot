import type { Metadata } from "next";
import { itemMarket, marketHouses } from "@kb/market";
import { Badge, Card, Container, DataTable, Disclosure, Input, PageHeader, SectionHeading, type Column } from "@/components/ui";
import Coins from "@/components/ui/Coins";
import { phoneFacts } from "@/components/ui/phone-facts";
import { QUALITY_TEXT, qualityOf } from "@/components/ui/quality";
import { NAMES_UNREAD, SuggestField } from "@/components/ui/SearchBar";
import { CLIENT_CRATES } from "@/data/game-data/client-crates";
import { HOUSES, houseSlug, realmForSlug, realmSlug, scanDayText } from "@/lib/auction-house";
import { realmChoice } from "@/lib/realms";
import { trailFor } from "@/lib/breadcrumbs";
import { STALE_DAYS } from "@/lib/crafting-profit";
import { parseMoney } from "@/lib/money-input";
import { itemText } from "@/lib/item-text";
import { NAME_FROM, shownItemName, type ShownItemName } from "@/lib/items";
import { loadPickNames, pickItem, type PickedItem } from "@/lib/pick-item";
import { pageMetadata } from "@/lib/seo";
import { loadShownNames } from "@/lib/shown-item-names";
import { uploadStore } from "@/lib/upload-store";
import { realmHouseParams } from "../../auctions/RealmHousePicker";
import { STACKED_SELECT_CLASS } from "../controls";

export const dynamic = "force-dynamic";
const PATH = "/tools/professions/delivery-cost";
const LEDE = "Compare the cost of filling a Waylaid Crate or completing a Craftsman's Writ.";
// Every Waylaid Crate and its alternative bundles, from the crate's fill spell in the client build (client-crates.json).
const CRATES = Object.entries(CLIENT_CRATES.crates).map(([id, crate]) => ({
  id, bundles: crate.bundles.map(([item, quantity]) => ({ item: String(item), quantity: String(quantity) })),
}));
// One row per alternative of the crate with the most, and never fewer than four for a delivery entered by hand.
const BUNDLES = Array.from({ length: Math.max(4, ...CRATES.map((c) => c.bundles.length)) }, (_, i) => i + 1);
type Crate = (typeof CRATES)[number];
const crateSearch = (crate: Crate) => ({
  entryItem: crate.id,
  ...Object.fromEntries(crate.bundles.flatMap(({ item, quantity }, index) => [
    [`item${index + 1}`, item], [`quantity${index + 1}`, quantity],
  ])),
});
const crateLabel = (id: string, name: ShownItemName | null) => name?.name.replace(/^Waylaid Crate:\s*/, "") || `Item ${id}`;

export const metadata: Metadata = pageMetadata({ title: "WoW Forever Delivery Cost", description: LEDE, path: PATH });

type Search = Record<string, string | string[] | undefined>;
type Price = { copper: number | null; basis: string };
type Result = { option: number; item: number | null; name: ShownItemName | null; cost: number | null; net: number | null; perFavor: number | null; price: Price };

/** `filled` on a form drawn with something entered by hand; a crate's ID when drawn for a crate, blank on an empty form. */
const BY_HAND = "hand";
const BY_HAND_FIELD = /^(?:entry|payout|favor|entryItem|(?:item|quantity|unit)\d+)$/;
const holds = (raw: Search, fields: RegExp) => Object.entries(raw).some(([key, value]) => fields.test(key) && first(value));

/** What a change of crate drops, by the fields that hold it. */
const DROPS: [string, RegExp][] = [
  ["crate or writ price", /^entry$/], ["material prices", /^unit\d+$/], ["coin reward", /^payout$/], ["Favor", /^favor$/],
  ["writ", /^entryItem$/], ["materials", /^item\d+$/], ["quantities", /^quantity\d+$/],
];
/** What the visitor put in themselves: whatever is filled in and is not what the form was drawn with. */
const typedInto = (raw: Search, drawn: Search) => {
  const typed = Object.keys(raw).filter((key) => first(raw[key]) && first(raw[key]) !== first(drawn[key]));
  return DROPS.filter(([, fields]) => typed.some((key) => fields.test(key))).map(([what]) => what);
};
const list = new Intl.ListFormat("en-GB");

/**
 * What the form says once its crate is applied. A newly picked crate fills in its own bundles. `filled` says what the
 * fields were drawn for: values typed for one crate or writ are not the next one's, so a change drops them, and `cleared`
 * names what went. On an empty form the crate and its price can be entered together, so those prices stay.
 */
function withCrate(raw: Search): { search: Search; crate?: Crate; cleared: { from?: Crate; what: string[] } | null } {
  const choice = raw.crate === undefined ? null : first(raw.crate);
  const picked = CRATES.find((c) => c.id === choice);
  const drawn = first(raw.filled);
  const before = CRATES.find((c) => c.id === drawn);
  // A link from before the crate list was a field names the crate by its item ID. The form always sends its choice.
  if (choice === null) return { search: raw, crate: CRATES.find((c) => c.id === first(raw.entryItem)), cleared: null };
  if (before === picked) return { search: raw, crate: picked, cleared: null };
  const dropped = before !== undefined || drawn === BY_HAND;
  const kept = Object.entries(raw).filter(([key]) => /^(?:realm|house|calculate)$/.test(key) || (!dropped && /^(?:entry|payout|favor)$/.test(key)));
  const gone = Object.fromEntries(Object.entries(raw).filter(([key]) => !kept.some(([k]) => k === key)));
  const what = typedInto(gone, before ? crateSearch(before) : {});
  return {
    search: { ...Object.fromEntries(kept), ...(picked && crateSearch(picked)) }, crate: picked,
    cleared: what.length ? { from: before, what } : null,
  };
}

const first = (value: Search[string]) => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
const integer = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : null;
const positive = (value: string) => integer(value) || null;
const price = (value: number | null) => value === null ? "Unknown" : <Coins copper={value} />;

const badMoney = (value: string) => value !== "" && parseMoney(value) === null ? "Not a price. Write it like 1g 27s 2c." : null;
const badCount = (value: string) => value !== "" && integer(value) === null ? "Enter a whole number." : null;
const badItem = (picked: PickedItem | undefined) => {
  if (picked?.state === "choose" && picked.choices.length === 1) return "One item could match. Confirm it in the list under the form.";
  if (picked?.state === "choose") return "More than one item could match. Pick yours in the list under the form.";
  if (picked?.state === "none") return `No item found for “${picked.text}”. Try another name or an item ID.`;
  return picked?.state === "unread" ? NAMES_UNREAD : null;
};
const badQuantity = (value: string) => positive(value) === null ? "Enter a quantity, 1 or more." : null;

/** What an item field was sent with. An ID may have leading zeros, which old links and saved forms can hold. */
const itemSent = (value: string) => String(positive(value) ?? value);

const FORM_ID = "delivery-form";
/** A choice from the list under the form comes as "item1:50002" with the rest of the form, and settles that one field. */
function withChoice({ choice, ...sent }: Search): Search {
  const [, name, id] = /^(entryItem|item[1-9]\d?):([1-9]\d{0,8})$/.exec(first(choice)) ?? [];
  return name ? { ...sent, [name]: id } : sent;
}

const fieldId = (name: string) => `delivery-${name}`;

/** One labelled field, with its hint and, after a calculation that could not read it, what is wrong with it. */
function Field({ name, label, search, hint, error, money }: {
  name: string; label: string; search: Search; hint?: string; error?: string | null; money?: boolean;
}) {
  // No number keypad on a phone for a price: it has no g, s or c.
  const kind = money ? { placeholder: "1g 27s 2c", autoComplete: "off", autoCapitalize: "none" } : { inputMode: "numeric" as const, maxLength: 9 };
  return <div className="min-w-0">
    <label className="grid gap-1 text-cell text-fg-2">
      {label}
      <Input id={fieldId(name)} name={name} {...kind} className="scroll-mt-32" defaultValue={first(search[name])} aria-invalid={error ? true : undefined}
        aria-describedby={[error && `${name}-error`, hint && `${name}-hint`].filter(Boolean).join(" ") || undefined} />
    </label>
    {error && <p id={`${name}-error`} className="mt-1 text-meta text-warning">{error}</p>}
    {hint && <p id={`${name}-hint`} className="mt-1 text-meta text-muted">{hint}</p>}
  </div>;
}

/** A field that takes an item by name, with the same type-ahead as item compare; an ID still works. */
function ItemField({ name, label, text, error }: { name: string; label: string; text: string; error?: string | null }) {
  return <div className="min-w-0">
    {/* Keyed by what it was drawn with, so picking an item from the list under the form changes the field too. */}
    <SuggestField key={text} id={fieldId(name)} name={name} label={label} labelClassName="mb-1 block text-cell text-fg-2" placeholder="Type an item name"
      defaultValue={text} scope="item" pick invalid={!!error} describedBy={error ? `${name}-error` : undefined}
      className="min-h-11 w-full min-w-0 scroll-mt-32 rounded-control border border-edge bg-canvas px-3 py-2 text-base text-fg placeholder:text-muted focus:border-accent" />
    {error && <p id={`${name}-error`} className="mt-1 break-words text-meta text-warning">{error}</p>}
  </div>;
}

/** The items a typed name could mean. Each sends the form as it stands now, so nothing typed since is lost. */
function ItemChoices({ name, picked }: { name: string; picked: PickedItem | undefined }) {
  if (picked?.state !== "choose") return null;
  return <ul role="list" className="mb-2 flex flex-wrap gap-2">
    {picked.choices.map((c) => <li key={c.id} className="min-w-0">
      <button type="submit" form={FORM_ID} name="choice" value={`${name}:${c.id}`}
        className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-control border border-line bg-canvas px-3 text-left text-sm hover:border-edge">
        <span className={`min-w-0 break-words ${typeof c.quality === "number" && c.quality <= 5 ? QUALITY_TEXT[qualityOf(c.quality)] : "text-fg"}`}>{c.label}</span>
        <span className="shrink-0 text-muted">{`Item ${c.id}`}</span>
      </button>
    </li>)}
  </ul>;
}

/** An amount, or "Unknown" with what is missing to work it out. */
const Amount = ({ value, needs }: { value: number | null; needs: string }) =>
  value === null ? <>Unknown <span className="text-meta text-muted sm:block">{needs}</span></> : price(value);

/** A shown item name with its source: a tooltip for players' and the wiki's names, the unconfirmed marker for the files'. */
function NameText({ name }: { name: ShownItemName }) {
  if (name.source === "files") return <>{name.name} <Badge tone="files" /></>;
  return <span title={NAME_FROM[name.source]}>{name.name}</span>;
}

function quote(
  manual: string, itemId: number | null, lookup: (id: number) => Price,
): Price {
  if (manual) return { copper: parseMoney(manual), basis: "Your price" };
  return itemId === null ? { copper: null, basis: "No unit price entered" } : lookup(itemId);
}

export default async function DeliveryCostPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { search, crate, cleared } = withCrate(withChoice(await searchParams));
  const { realm, house } = realmHouseParams(search);
  const calculated = first(search.calculate) === "1";
  const now = new Date();
  const [loaded, shown] = await Promise.all([uploadStore.loadMarket().catch(() => null), loadShownNames().catch(() => null)]);
  const state = loaded?.state ?? null;
  // Crate and material names follow the item name rule (shown-item-names.ts); without one a row reads "Item N".
  const nameOf = (id: number) => shown ? shownItemName(id, shown.agreed, shown.matched?.names) : null;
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

  const crates = CRATES.map((c) => ({ id: c.id, name: nameOf(Number(c.id)) }))
    .sort((a, b) => crateLabel(a.id, a.name).localeCompare(crateLabel(b.id, b.name), "en", { numeric: true }));
  const crateName = crate ? nameOf(Number(crate.id)) : null;
  // A crate brings its own item and bundles; every other item is one the visitor gave, by name or by ID.
  const ofCrate = (name: string) => !!crate && (name === "entryItem" || crate.bundles.some((bundle) => bundle.item === first(search[name])));
  const given = ["entryItem", ...BUNDLES.map((option) => `item${option}`)].filter((name) => first(search[name]) && !ofCrate(name));
  const pickNames = given.length ? await loadPickNames() : null;
  const picked = new Map(await Promise.all(given.map(async (name) => [name, await pickItem(itemSent(first(search[name])), pickNames)] as const)));
  const itemFor = (name: string) => {
    const item = picked.get(name);
    if (!item) return positive(first(search[name]));
    return item.state === "item" ? item.id : null;
  };
  /** What the field shows: the item found, as "Linen Cloth (2589)", or the text as it was typed. */
  const textFor = (name: string) => {
    const item = picked.get(name);
    return item?.state === "item" ? itemText(item.id, item.name) : first(search[name]);
  };
  const entry = quote(first(search.entry), itemFor("entryItem"), lookup);
  const payout = parseMoney(first(search.payout));
  const favor = positive(first(search.favor));
  const options = BUNDLES.map((option) => {
    const item = first(search[`item${option}`]);
    const id = itemFor(`item${option}`);
    const name = id === null ? null : nameOf(id);
    // One of the crate's own materials, whose name stands in the heading in place of a field.
    const own = item && ofCrate(`item${option}`) ? name : null;
    return { option, item, id, name, own, quantity: first(search[`quantity${option}`]), unit: first(search[`unit${option}`]) };
  });
  const bundles = options.filter(({ item, quantity, unit }) => item || quantity || unit);
  // What the form cannot read, by field. The page says so, not the browser: a browser stops at a bad value inside a closed section without a word.
  const errors: Record<string, string | null> = calculated ? {
    entry: badMoney(first(search.entry)), payout: badMoney(first(search.payout)), favor: badCount(first(search.favor)), entryItem: badItem(picked.get("entryItem")),
    ...Object.fromEntries(bundles.flatMap((b) => [
      [`item${b.option}`, badItem(picked.get(`item${b.option}`))], [`quantity${b.option}`, badQuantity(b.quantity)], [`unit${b.option}`, badMoney(b.unit)],
    ])),
  } : {};
  const wrong = Object.entries(errors).flatMap(([name, error]) => error ? [{ name, error }] : []);
  const invalid = wrong.length > 0;

  const rows: Result[] = calculated && !invalid ? bundles.map((b) => {
    const item = b.id;
    const quantity = positive(b.quantity)!;
    const unit = quote(b.unit, item, lookup);
    const total = entry.copper === null || unit.copper === null ? null : entry.copper + quantity * unit.copper;
    const cost = Number.isSafeInteger(total) ? total : null;
    const net = cost === null || payout === null ? null : cost - payout;
    return { option: b.option, item, name: b.name, price: unit, cost, net, perFavor: net === null || favor === null ? null : Math.round(net / favor) };
  }) : [];
  // Open when it holds something the visitor typed, or something the answer still needs.
  const adjust = [search.entry, search.payout, search.favor, ...bundles.map((b) => b.unit)].some((v) => first(v))
    || (!crate && bundles.length > 0) || (calculated && (invalid || !bundles.length || rows.some((r) => r.cost === null)));
  const lowest = rows.length > 1 && rows.every((r) => r.cost !== null) ? Math.min(...rows.map((r) => r.cost!)) : null;
  const cheapest = (r: Result) => lowest !== null && r.cost === lowest;
  const shownBundles = Math.max(1, bundles.at(-1)?.option ?? 0);
  const drawnFor = crate?.id ?? (holds(search, BY_HAND_FIELD) ? BY_HAND : "");
  const labels: Record<string, string> = { entryItem: "Writ (name or item ID)", entry: crate ? "Empty crate price" : "Writ price", payout: "Coin reward", favor: "Merchant’s Favor earned" };
  const labelOf = (name: string) => {
    const [, part, option] = /^(item|quantity|unit)(\d+)$/.exec(name) ?? [];
    return part ? `Bundle ${option}, ${part === "item" ? "material" : part === "quantity" ? "quantity" : "price per unit"}` : labels[name];
  };
  const field = (name: string, label: string, more?: { hint?: string; money?: boolean }) => <Field name={name} label={label} search={search} error={errors[name]} {...more} />;
  const itemField = (name: string, label: string) => <ItemField name={name} label={label} text={textFor(name)} error={errors[name]} />;
  /** What the list under the form asks about a name that needs a choice. */
  const asks = (name: string) => {
    const item = picked.get(name);
    if (item?.state !== "choose") return null;
    return item.choices.length === 1 ? "Is it this one?" : "Which one?";
  };
  const bundleRows = options.map(({ option, item, own }) => <fieldset key={option} className={`grid gap-3 border-t border-line pt-3 ${own ? "grid-cols-2" : "sm:grid-cols-3"}`}>
    <legend className="pr-2 text-control text-fg">Bundle {option}{own && <> · <NameText name={own} /></>}</legend>
    {own ? <input type="hidden" name={`item${option}`} value={item} /> : itemField(`item${option}`, "Material (name or item ID)")}
    {field(`quantity${option}`, "Quantity")}
    {field(`unit${option}`, "Price per unit", { money: true })}
  </fieldset>);
  const columns: Column<Result>[] = [
    { key: "bundle", header: "Option", cell: (r) => <div>
      Bundle {r.option}{r.name ? <> · <NameText name={r.name} /></> : r.item === null ? "" : ` · Item ${r.item}`}
      {cheapest(r) && <div className="text-meta text-accent">Lowest complete cost</div>}
    </div> },
    { key: "unit", header: "Material unit price", cell: (r) => <>
      {price(r.price.copper)} <span className="text-meta text-muted sm:block">{r.price.basis}</span>
    </> },
    { key: "cost", header: "Total cost", numeric: true, cell: (r) => <Amount value={r.cost} needs={
      entry.copper === null ? "Needs the crate or writ price" : r.price.copper === null ? "Needs the material price" : "Too large to add up"} /> },
    { key: "net", header: "Cost after reward", numeric: true, cell: (r) => <Amount value={r.net} needs={r.cost === null ? "Needs the total cost" : "Needs the coin reward"} /> },
    { key: "favor", header: "Net per Favor", numeric: true, cell: (r) => <Amount value={r.perFavor} needs={r.net === null ? "Needs the cost after reward" : "Needs the Favor earned"} /> },
  ];

  return <Container width="data">
    <PageHeader title="Delivery cost" lede={LEDE} trail={trailFor(PATH)!} />
    <Card className="mb-6">
      <form id={FORM_ID} action={`${PATH}#delivery-result`} method="get" noValidate className="space-y-5">
        <input type="hidden" name="calculate" value="1" />
        <div className="space-y-2">
          <SectionHeading as="h2">Where</SectionHeading>
          <p className="text-sm text-fg-2">Choose a realm and auction house to fill blank prices from Everloot’s market values.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-cell text-fg-2">Realm
              <select name="realm" className={STACKED_SELECT_CLASS} defaultValue={realm ?? ""}>
                <option value="">Choose a realm</option>
                {realm && !realms.has(realm) && <option value={realm}>Selected realm unavailable</option>}
                {[...realms].map(([slug, name]) => <option key={slug} value={slug}>{realmChoice(name, [...realms.values()])}</option>)}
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
        <div className="space-y-2">
          <SectionHeading as="h2">Crate</SectionHeading>
          <p className="text-sm text-fg-2">Choose a Waylaid Crate to compare its material bundles, read from Forever client build {CLIENT_CRATES.build.version}. For a writ, enter its materials below.</p>
          <label className="grid min-w-0 gap-1 text-cell text-fg-2 sm:max-w-md">Waylaid Crate
            <select name="crate" className={STACKED_SELECT_CLASS} defaultValue={crate?.id ?? ""}>
              <option value="">None, I’ll enter the materials</option>
              {crates.map(({ id, name }) => <option key={id} value={id}>{crateLabel(id, name)}{name?.source === "files" && " (unconfirmed)"}</option>)}
            </select>
          </label>
          <input type="hidden" name="filled" value={drawnFor} />
          {cleared && <p role="status" className="text-sm text-fg-2">{`What you entered ${cleared.from ? `for ${crateLabel(cleared.from.id, nameOf(Number(cleared.from.id)))}` : "by hand"} was cleared: ${list.format(cleared.what)}.`}</p>}
        </div>
        <Disclosure as="h2" summary="Prices, reward and bundles" open={adjust} wide>
          <p className="text-sm">Enter prices like 1g 27s 2c, or a plain number of copper. Enter 0 for anything you already have. A blank price uses a recent Everloot market value.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {crate ? <input type="hidden" name="entryItem" value={crate.id} /> : itemField("entryItem", labels.entryItem)}
            {field("entry", labels.entry, { money: true })}
            {field("payout", labels.payout, { money: true, hint: "Needed for the cost after reward" })}
            {field("favor", labels.favor, { hint: "Needed for the net per Favor" })}
          </div>
          <p className="text-sm">{crate
            ? <>Each bundle is one way to fill {crateName ? <NameText name={{ ...crateName, name: crateLabel(crate.id, crateName) }} /> : crateLabel(crate.id, null)}.</>
            : "Enter one bundle per alternative. For a bundle with several materials, enter their total price and set the quantity to 1."}</p>
          {bundleRows.slice(0, shownBundles)}
          {shownBundles < bundleRows.length && <Disclosure summary="Add more bundles" wide>{bundleRows.slice(shownBundles)}</Disclosure>}
        </Disclosure>
        <button type="submit" className="btn btn-primary">Calculate costs</button>
      </form>
    </Card>
    {calculated && <div id="delivery-result" className="scroll-mt-24">
      {invalid && <div className="space-y-2 text-sm">
        <p role="alert" className="text-warning">Nothing was calculated yet. Fix {wrong.length === 1 ? "this field" : "these fields"}, then calculate again.</p>
        {/* The page lands here, past the form, so each one leads back to its field. */}
        <ul>{wrong.map(({ name, error }) => <li key={name}>
          <a href={`#${fieldId(name)}`} className="inline-flex min-h-11 items-center lnk sm:min-h-8">{labelOf(name)}</a>
          <span className="break-words text-fg-2"> · {asks(name) ?? error}</span>
          <ItemChoices name={name} picked={picked.get(name)} />
        </li>)}</ul>
        <p className="text-fg-2">Leave an unknown reward or price blank.</p>
      </div>}
      {!invalid && !bundles.length && <p role="status" className="text-sm text-fg-2">Choose a crate, or enter at least one material bundle.</p>}
      {rows.length > 0 && <section aria-labelledby="delivery-estimate" className="space-y-3">
        <SectionHeading id="delivery-estimate">Estimated totals</SectionHeading>
        {crate && <p className="text-sm text-fg">{crateName ? <NameText name={{ ...crateName, name: crateLabel(crate.id, crateName) }} /> : crateLabel(crate.id, null)}</p>}
        <p className="text-sm text-fg-2">{crate ? "Empty crate" : "Writ"} · {price(entry.copper)} · {entry.basis}</p>
        {rows.some((r) => r.cost === null) && <p className="text-sm text-fg-2">Some prices are missing. Add them above, under “Prices, reward and bundles”.</p>}
        {market && house && <p className="text-sm text-fg-2">Using {market.name} · {house}</p>}
        <DataTable caption="Estimated cost by material bundle" columns={columns} rows={rows} meta={phoneFacts(columns)} rowKey={(r) => String(r.option)} fromFiles={(r) => r.name?.source === "files"}
          rowClass={(r) => cheapest(r) ? "bg-accent/10" : undefined} />
      </section>}
    </div>}
  </Container>;
}
