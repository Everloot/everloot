import FilterMenus from "./FilterMenus";
import Icon from "./Icon";
import Link from "./PendingLink";
import type { CSSProperties, ReactNode } from "react";

/** One choice in a filter menu: a link to the list with that choice toggled, so a filtered view is a URL. */
export interface FilterOption {
  label: ReactNode; href: string; on: boolean; count?: number; className?: string; style?: CSSProperties;
  /** "Any zone", "All classes": the no-filter choice, which never lights the button. */
  reset?: boolean;
}

export type FilterControl =
  /**
   * A dropdown button. `multi` draws a box before each option (several can be on at once). `note` is a plain line
   * under the choices, not one itself: "Not recorded: 2,829", the rows no option holds.
   */
  | { type: "menu"; key: string; label: string; options: FilterOption[]; multi?: boolean; note?: string }
  /** A yes-only filter: on or off ("Crafted"). */
  | { type: "toggle"; key: string; label: string; href: string; on: boolean };

export interface FilterBarProps {
  /** What the bar filters, for screen readers: "Item filters". */
  label: string;
  /** A name box: a GET form that keeps the other filters as hidden fields. */
  search?: { action: string; value?: string; placeholder: string; label: string; keep: Record<string, string>; visibleOnMobile?: boolean; submitLabel?: string };
  controls: FilterControl[];
  /** How many filters are on; above 0 the bar offers `clearHref`. */
  active: number;
  clearHref: string;
  /** Right of the filters: the result strip. */
  aside?: ReactNode;
  /** Additional content inside the collapsible filter panel. */
  children?: ReactNode;
  /** Every choice and Clear filters carry rel="nofollow": for filters a crawler should not walk. */
  nofollow?: boolean;
}

const control = "ctl inline-flex items-center gap-1.5 whitespace-nowrap border px-3";
const idle = "border-edge text-fg-2 hover:border-fg-2 hover:text-fg";
/** On: an accent edge and tint; each control adds a ticked box or the chosen value, so colour is never the only sign. */
const lit = "border-accent bg-accent/[0.14] text-fg";

// Points up while its own <details> is open (a menu inside the phone sheet does not follow the sheet).
function Chevron() {
  return <Icon name="chevron" className="text-muted [[open]>summary>&]:rotate-180" />;
}

/** The square box of a choice that is on or off, ticked when on. Square, since a round one reads as "pick one". */
function Box({ on }: { on: boolean }) {
  return <span aria-hidden="true" className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[2px] border ${on ? "border-accent bg-accent text-bg" : "border-edge"}`}>{on && <Icon name="check" />}</span>;
}

function Menu({ c: given, rel }: { c: Extract<FilterControl, { type: "menu" }>; rel?: string }) {
  // A choice that matches nothing is noise ("Alliance 0" before launch): it stays only while selected, and a menu
  // left with nothing to pick is not drawn.
  const c = { ...given, options: given.options.filter((o) => o.reset || o.on || o.count !== 0) };
  if (!c.options.some((o) => !o.reset)) return null;
  const on = c.options.filter((o) => o.on && !o.reset);
  const summary = on.length === 0 ? c.label : on.length === 1 ? <>{c.label}: <span className="text-fg">{on[0].label}</span></> : <>{c.label} ({on.length})</>;
  return (
    // `name` makes the menus one group: opening one closes the other.
    <details name="filters" className="relative" data-filter={c.key}>
      <summary className={`${control} cursor-pointer list-none [&::-webkit-details-marker]:hidden ${on.length ? lit : idle}`}>
        {summary}<Chevron />
      </summary>
      <ul className="pop z-30 mt-1 max-h-80 min-w-52 overflow-y-auto rounded-control border border-edge bg-panel p-1 sm:absolute sm:left-0 sm:top-full">
        {c.options.map((o, i) => (
          <li key={i}>
            {/* Short shared classes (globals.css): a bar holds dozens of these choices. */}
            <Link href={o.href} rel={rel} aria-current={o.on ? "true" : undefined} className="fm-opt">
              {c.multi && <Box on={o.on} />}
              <span className={["fm-lbl", o.on && !c.multi ? "text-fg" : "", o.className ?? ""].filter(Boolean).join(" ")} style={o.style}>{o.label}</span>
              {o.count !== undefined && <span className="tabular-nums text-muted">{o.count.toLocaleString("en-US")}</span>}
              {o.on && !c.multi && <Icon name="check" className="shrink-0 text-accent" />}
              {o.on && <span className="sr-only">(selected)</span>}
            </Link>
          </li>
        ))}
        {c.note && <li className="px-2 py-1.5 text-meta text-muted">{c.note}</li>}
      </ul>
    </details>
  );
}

function FilterSearch({ search }: { search: NonNullable<FilterBarProps["search"]> }) {
  return (
    <form action={search.action} method="get" role="search" aria-label={search.label} className={`flex min-w-0 ${search.visibleOnMobile ? "max-sm:flex-1" : "max-sm:w-full"}`}>
      {Object.entries(search.keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label htmlFor="filter-q" className="sr-only">{search.label}</label>
      <input
        id="filter-q"
        name="q"
        type="search"
        defaultValue={search.value ?? ""}
        maxLength={60}
        placeholder={search.placeholder}
        className={`ctl w-full min-w-0 border bg-panel px-3 text-fg placeholder:text-muted focus:border-accent focus:outline-none sm:w-44 ${search.value ? "border-accent" : "border-edge"}`}
      />
      <button type="submit" className="btn btn-sm ml-2 shrink-0 max-sm:min-h-11">{search.submitLabel ?? "Search"}</button>
    </form>
  );
}

function Controls({ search, controls, active, clearHref, nofollow }: FilterBarProps) {
  const rel = nofollow ? "nofollow" : undefined;
  return (
    <>
      {search && !search.visibleOnMobile && <FilterSearch search={search} />}
      {controls.map((c) => c.type === "menu"
        // Keyed on its choices, so after a client-side navigation the menu comes back closed.
        ? <Menu key={`${c.key}-${c.options.map((o) => Number(o.on)).join("")}`} c={c} rel={rel} />
        : <Link key={c.key} href={c.href} rel={rel} aria-current={c.on ? "true" : undefined} className={`${control} ${c.on ? lit : idle}`}>
            <Box on={c.on} />{c.label}
          </Link>)}
      {active > 0 && <Link href={clearHref} rel={rel} className="ctl inline-flex items-center px-2 text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Clear {active} {active === 1 ? "filter" : "filters"}</Link>}
    </>
  );
}

/** One dropdown on its own, outside a bar (the realm picker's realm menu): the same button and list as a bar's. */
export function FilterMenu({ label, control }: { label: string; control: Extract<FilterControl, { type: "menu" }> }) {
  return (
    <FilterMenus label={label} className="flex flex-wrap items-center gap-2">
      <Menu key={control.options.map((o) => Number(o.on)).join("")} c={control} />
    </FilterMenus>
  );
}

/**
 * The filter row above a database list: one wrapping row of 32 px dropdown buttons and toggles, every choice a
 * link (the filters live in the URL, so a view can be shared and works without JavaScript). Below 640 px the
 * controls fold into one "Filters (n)" button that opens them as a sheet; the current order, the aside and a pinned
 * search stay in view.
 *
 * The controls are drawn once for both widths. The phone sheet is a checkbox and its label (a closed <details>
 * cannot be shown by CSS in every browser we support): checked, or from 640 px, the same row shows. Without
 * JavaScript it all still works.
 */
export default function FilterBar(props: FilterBarProps) {
  const { label, active, aside, search } = props;
  // The order the list is in, beside the phone button that folds the Sort menu away.
  const sort = props.controls.find((c) => c.type === "menu" && c.key === "sort");
  const order = sort?.type === "menu" ? sort.options.find((o) => o.on)?.label : undefined;
  const sheetActive = active - Number(Boolean(search?.visibleOnMobile && search.value));
  const sheet = `filter-sheet-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <FilterMenus label={label} className="flex flex-wrap items-center gap-2">
      {search?.visibleOnMobile && <FilterSearch search={search} />}
      <input type="checkbox" id={sheet} data-filter-sheet aria-controls={`${sheet}-panel`} className="peer sr-only sm:hidden" />
      <label htmlFor={sheet} className={`${control} cursor-pointer select-none peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent sm:hidden ${sheetActive ? lit : idle}`}>
        Filters{sheetActive > 0 && <span className="tabular-nums"> ({sheetActive})</span>}<Icon name="chevron" className="text-muted [:checked+label>&]:rotate-180" />
      </label>
      {order && <span data-filter-order className="min-w-0 text-meta text-muted sm:hidden">Sort: <span className="text-fg-2">{order}</span></span>}
      <div id={`${sheet}-panel`} data-filter-sheet-panel className="pop hidden w-full flex-wrap gap-2 rounded-control border border-line bg-panel p-2 peer-checked:flex sm:contents">
        <Controls {...props} />
        {props.children}
      </div>
      {aside && <div className="ml-auto min-w-0 max-sm:w-full">{aside}</div>}
    </FilterMenus>
  );
}
