"use client";

import Link from "@/components/Link";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import GameIcon from "@/components/game/GameIcon";
import { track } from "@/lib/analytics/track";
import type { EventMap } from "@/lib/analytics/events";
import type { PeopleSearch } from "@/lib/people-search-types";
import { itemText, namedId } from "@/lib/item-text";
import { CLASS_TEXT, classColour } from "./class-colour";
import Icon from "./Icon";
import { QUALITY_TEXT, qualityOf } from "./quality";

/**
 * One row under the field: a database page from GET /search/suggest, or (unscoped only) a character or guild from
 * GET /search/people. Characters and guilds have no id; their `note` says who and where.
 */
export interface Suggestion {
  type: "item" | "npc" | "vendor" | "quest" | "object" | "spell" | "zone" | "instance" | "guide" | "character" | "guild" | "all"; id?: number; label: string; href: string;
  quality?: number | null; icon?: string; note?: string;
  /** A character or guild whose name is the text (from /search/people); a database row is exact when its label is the text. */
  exact?: boolean;
  /** A character's class ("warrior") and a guild's faction ("Horde"), for the row's colour. */
  class?: string; faction?: string;
}

const TYPE_LABEL: Record<Suggestion["type"], string> = { item: "Item", npc: "NPC", vendor: "Vendor", quest: "Quest", object: "Object", spell: "Spell", zone: "Zone", instance: "Instance", guide: "Guide", character: "Character", guild: "Guild", all: "Search" };
/** The row's right-hand note: a dungeon or raid says which and its level, a character or guild who and where; the rest their type and id. */
const typeNote = (row: Suggestion) => row.note ?? `${TYPE_LABEL[row.type]}${row.id === undefined || row.label.endsWith(String(row.id)) ? "" : ` ${row.id}`}`;
/** An item's quality colour, a character's class colour; plain text for the rest. */
const labelColour = (row: Suggestion) =>
  row.type === "item" && typeof row.quality === "number" && row.quality <= 5 ? QUALITY_TEXT[qualityOf(row.quality)]
    : (row.type === "character" && classColour(CLASS_TEXT, row.class)) || "text-fg";
export const SEARCH_SCOPES = [
  { value: "", label: "All" }, { value: "item", label: "Items" }, { value: "npc", label: "NPCs" }, { value: "quest", label: "Quests" }, { value: "object", label: "Objects" },
] as const;

/** Said by a field that picks an item when the names cannot be read: that is not the same as no item by that name. */
export const NAMES_UNREAD = "Item names could not be searched right now. An item ID still works here.";

/** Database pages answered for a text, kept for the page's life. Characters and guilds are never kept, so a hide shows at once. */
const cache = new Map<string, Suggestion[]>();
const NO_SUGGESTIONS: Suggestion[] = [];

const LIMIT = 8;
/** At most this many character and guild rows; database pages come first and fill the rest of the 8. */
export const PEOPLE_ROWS = 3;

/** The rows /search/people adds: characters, then guilds, an exact name first. */
export function peopleRows(body: Partial<PeopleSearch> | null): Suggestion[] {
  const rows = [...(body?.characters?.results ?? []), ...(body?.guilds?.results ?? [])];
  return rows.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, PEOPLE_ROWS)
    .map((r) => ({ type: r.type, label: r.label, href: r.href, note: r.meta, exact: r.exact, ...(r.class ? { class: r.class } : {}), ...(r.faction ? { faction: r.faction } : {}) }));
}

/** The list's sections, in order: each row type belongs to one; the "All results" row closes the list outside them. */
export const SECTIONS = [
  { key: "characters", label: "Characters", types: ["character"] },
  { key: "guilds", label: "Guilds", types: ["guild"] },
  { key: "items", label: "Items", types: ["item"] },
  { key: "places", label: "Zones & NPCs", types: ["zone", "instance", "npc", "vendor"] },
  { key: "other", label: "Quests & objects", types: ["quest", "object"] },
  { key: "spells", label: "Spells", types: ["spell"] },
  { key: "guides", label: "Guides", types: ["guide"] },
] as const satisfies readonly { key: string; label: string; types: readonly Suggestion["type"][] }[];

/**
 * The rows grouped into their sections, empty ones left out, each keeping the order it arrived in. Characters and guilds
 * lead; the database sections follow the server's ranking, the section of the best row first (a zone named by the text
 * above the items that only start with it).
 */
export function sectioned(rows: Suggestion[]): { key: string; label: string; rows: Suggestion[] }[] {
  const people = new Set<string>(["characters", "guilds"]);
  const first = (s: { rows: Suggestion[] }) => rows.indexOf(s.rows[0]!);
  return SECTIONS.map((s) => ({ key: s.key, label: s.label, rows: rows.filter((r) => (s.types as readonly string[]).includes(r.type)) }))
    .filter((s) => s.rows.length)
    .sort((a, b) => Number(!people.has(a.key)) - Number(!people.has(b.key)) || (people.has(a.key) ? 0 : first(a) - first(b)));
}

/** The first row, in list order, whose name is the text: what Enter opens when no row is picked. */
export function bestExact(rows: Suggestion[], text: string): Suggestion | undefined {
  const q = text.trim().toLowerCase();
  return rows.find((r) => r.type !== "all" && (r.exact ?? r.label.toLowerCase() === q));
}

/** Database pages first, cut so up to 3 character and guild rows fit under them in the 8. */
export function withPeople(database: Suggestion[], people: Suggestion[]): Suggestion[] {
  const kept = people.slice(0, PEOPLE_ROWS);
  return [...database.slice(0, LIMIT - kept.length), ...kept];
}

/** The last row under any suggestions: the search page for the text, in the box's scope. */
export function allResultsRow(text: string, scope: string): Suggestion {
  const q = text.trim();
  return { type: "all", label: `All results for “${q}”`, href: `/search?q=${encodeURIComponent(q)}${scope ? `&in=${scope}` : ""}` };
}

/**
 * Whether the text could start a character name (2 to 12 letters), a Forever surname or full name ("First Surname",
 * as armoryNameQuery in lib/armory reads it) or a guild name (2 to 24 letters, digits, spaces, apostrophes and
 * hyphens, starting with a letter or digit): the same rules as validPlayerName and validGuildName in the protocol
 * package, copied so the browser bundle does not load it. Text with no letter at all is an id ("6948"), the box's
 * most common lookup, so it never asks either. Only otherwise is /search/people asked.
 */
export function couldBeName(text: string): boolean {
  if (!/\p{L}/u.test(text)) return false;
  return /^\p{L}{2,24}(\s+\p{L}{1,24})?$/u.test(text) || (text.length >= 2 && text.length <= 24 && /^[\p{L}\p{N}][\p{L}\p{N} '\u2019-]*$/u.test(text));
}

/**
 * The type-ahead's request, lower case like this page's cache key and the edge's, so `Thrall` and `thrall` are
 * one request the edge can answer for every visitor (matching ignores case).
 */
export const suggestUrl = (text: string, scope: string) => `/search/suggest?q=${encodeURIComponent(text.trim().toLowerCase())}${scope ? `&in=${scope}` : ""}`;

/** Both requests wait this long after the last key; text shorter than MIN_CHARS asks nothing. */
export const PAUSE_MS = 200;
export const MIN_CHARS = 2;
/** A character and guild answer slower than this is dropped: the database rows never wait for it. */
export const PEOPLE_TIMEOUT_MS = 800;

/**
 * The suggestions for what is typed (2 characters or more), 200 ms after the last key; a newer text aborts the requests
 * of the older one. An unscoped box also asks /search/people (uncached) when the text could start a name; its rows
 * join the database rows when they arrive, and nothing waits for them. `failed` says the database pages could not be read.
 */
function useSuggestions(text: string, scope: string) {
  const q = text.trim();
  const key = `${scope}|${q.toLowerCase()}`;
  const [answer, setAnswer] = useState<{ key: string; rows: Suggestion[]; failed: boolean }>();
  useEffect(() => {
    if (q.length < MIN_CHARS) { setAnswer(undefined); return; }
    const hit = cache.get(key);
    const ctrl = new AbortController();
    let database: Suggestion[] | null = hit ?? null;
    let failed = false;
    let people: Suggestion[] = [];
    const show = () => { if (database && !ctrl.signal.aborted) setAnswer({ key, rows: withPeople(database, people), failed }); };
    show();
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (!hit) {
      timers.push(setTimeout(() => {
        // The site's own route, matched on the names the pages show (/api/suggest keeps the agreed names only).
        fetch(suggestUrl(q, scope), { signal: ctrl.signal })
          .then(async (r) => {
            if (!r.ok) throw new Error("Suggestions unavailable");
            const body = (await r.json()) as { results?: Suggestion[]; unread?: boolean };
            if (ctrl.signal.aborted) return;
            database = body.results ?? [];
            failed = body.unread === true;
            if (!failed) cache.set(key, database);
            show();
          })
          .catch(() => { database = []; failed = true; show(); });
      }, PAUSE_MS));
    }
    if (!scope && couldBeName(q)) {
      timers.push(setTimeout(() => {
        // A slow, failed or switched-off lookup adds no rows.
        const slow = new AbortController();
        ctrl.signal.addEventListener("abort", () => slow.abort());
        timers.push(setTimeout(() => slow.abort(), PEOPLE_TIMEOUT_MS));
        fetch(`/search/people?q=${encodeURIComponent(q)}`, { signal: slow.signal, cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((body) => { people = peopleRows(body); show(); })
          .catch(() => {});
      }, PAUSE_MS));
    }
    return () => { timers.forEach(clearTimeout); ctrl.abort(); };
  }, [key, q, scope]);
  return answer?.key === key ? answer : undefined;
}

/**
 * A search field with instant suggestions in sections (characters, guilds, items, zones and NPCs, quests and objects,
 * then a row for every result on the search page), as a combobox: arrow keys move through the list, Enter opens the
 * one picked, or the first row named exactly what is typed, or searches; Escape closes. Inside a GET form, so without
 * JavaScript it is a plain search. With `listFillsForm` the list is as wide as the nearest positioned box around the
 * field (a `relative` form holding the field and its button) instead of the field alone.
 *
 * With `pick` the field chooses an item for a form instead of opening its page: a row fills the field with the item's
 * name and ID ("Linen Cloth (2589)"), and Enter with no row picked sends the form, which reads a name or an ID.
 */
export function SuggestField({ id, name = "q", label, placeholder, defaultValue = "", scope = "", className, listClassName = "inset-x-0", listFillsForm = false, inputRef, describedBy, after, pick = false, invalid = false, required = false, labelClassName = "sr-only" }: {
  id: string; name?: string; label: string; placeholder?: string; defaultValue?: string; scope?: string; className: string; listClassName?: string;
  listFillsForm?: boolean; inputRef?: RefObject<HTMLInputElement | null>; describedBy?: string; after?: ReactNode;
  pick?: boolean; invalid?: boolean; required?: boolean; labelClassName?: string;
}) {
  const [text, setText] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  // The picked row is held by its link, so rows added under it (characters, guilds) leave the pick where it is.
  const [picked, setPicked] = useState<string | null>(null);
  // An item already picked is not searched again.
  const settled = pick && namedId(text) !== null;
  const suggestions = useSuggestions(settled ? "" : text, scope);
  const sections = sectioned(suggestions?.rows ?? NO_SUGGESTIONS);
  const found = sections.flatMap((s) => s.rows);
  const rows = found.length && !pick ? [...found, allResultsRow(text, scope)] : found;
  const active = picked === null ? -1 : rows.findIndex((r) => r.href === picked);
  const list = useRef<HTMLUListElement>(null);
  const listId = `${id}-suggestions`;
  const shown = open && rows.length > 0;
  const answered = !pick ? "Search to see all results." : suggestions?.failed ? NAMES_UNREAD : "No item found by that name. An item ID works too.";
  const status = open && !shown && !settled && text.trim().length >= MIN_CHARS
    ? suggestions ? answered : "Finding matches…"
    : "";
  useEffect(() => setPicked(null), [scope]);
  useEffect(() => {
    const scroller = list.current;
    const selected = scroller?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!shown || !scroller || !selected) return;
    // The "All results" row stays in view at the foot of the list and covers what is under it; a picking field has none.
    const footer = pick ? null : scroller.lastElementChild;
    if (selected === footer) return;
    const bounds = scroller.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    const bottom = footer ? footer.getBoundingClientRect().top : bounds.bottom;
    if (row.top < bounds.top) scroller.scrollTop += row.top - bounds.top;
    else if (row.bottom > bottom) scroller.scrollTop += row.bottom - bottom;
  }, [active, shown, pick]);

  const choose = (row: Suggestion) => { setText(itemText(row.id!, row.label)); setPicked(null); setOpen(false); };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" && rows.length) { event.preventDefault(); setOpen(true); setPicked(rows[(active + 1) % rows.length].href); }
    else if (event.key === "ArrowUp" && rows.length) { event.preventDefault(); setOpen(true); setPicked(rows[active <= 0 ? rows.length - 1 : active - 1].href); }
    else if (event.key === "Enter" && pick) { if (shown && active >= 0) { event.preventDefault(); choose(rows[active]!); } }
    // Each row is a link, so Enter follows the picked one the way a click does (client-side navigation).
    else if (event.key === "Enter" && shown && active >= 0) { event.preventDefault(); list.current?.querySelectorAll("a")[active]?.click(); setOpen(false); }
    else if (event.key === "Enter" && shown && bestExact(found, text)) {
      // The form's own submit handler still sees the search (its "search" event carries no text); an event sent by a
      // script never submits a form, so only the row's link navigates.
      event.preventDefault();
      event.currentTarget.form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      list.current?.querySelectorAll("a")[found.indexOf(bestExact(found, text)!)]?.click();
      setOpen(false);
    }
    else if (event.key === "Escape" && (shown || status)) { event.preventDefault(); event.stopPropagation(); setOpen(false); setPicked(null); }
  };

  const rowClass = (i: number) => `flex min-h-11 w-full items-center gap-3 border-l-2 px-3 py-1 text-left text-cell hover:bg-canvas sm:min-h-9 ${i === active ? "border-accent bg-canvas" : "border-transparent"}`;
  const content = (row: Suggestion) => <>
        {row.icon && <GameIcon src={row.icon} size={18} quality={row.type === "item" && typeof row.quality === "number" ? qualityOf(row.quality) : undefined} />}
        {row.faction && <span role="img" aria-label={row.faction} className={`h-2 w-2 shrink-0 rounded-full ${row.faction === "Alliance" ? "bg-faction-alliance" : row.faction === "Horde" ? "bg-faction-horde" : "bg-muted"}`} />}
        {/* Never cut short: a long name ("Thunderfury, Blessed Blade of the Windseeker") wraps whole beside its ID at
            390 px, and two names that start alike stay apart. */}
        <span className={`min-w-0 flex-1 ${row.type === "all" ? "truncate" : "break-words"} ${labelColour(row)}`}>{row.label}</span>
        <span className="max-w-[45%] shrink-0 text-right text-cell-2 text-muted [overflow-wrap:anywhere]">{typeNote(row)}</span>
        {row.type === "all" && <Icon name="chevron" className="-rotate-90 shrink-0 text-muted" />}
  </>;
  const option = (row: Suggestion, i: number) => (
    <li key={`${row.type}-${row.href}`} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={row.type === "all" ? "sticky bottom-0 mt-1 border-t border-line bg-panel" : undefined}>
      {pick ? <button type="button" tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(row)} className={rowClass(i)}>{content(row)}</button> : <Link
        href={row.href}
        tabIndex={-1}
        // Pressing a row must not take focus from the field first, or the list closes before the click lands.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen(false)}
        className={rowClass(i)}
      >
        {content(row)}
      </Link>}
    </li>
  );

  return (
    <div className={`${listFillsForm ? "" : "relative "}min-w-0 flex-1`}>
      <label htmlFor={id} className={labelClassName}>{label}</label>
      <input
        ref={inputRef}
        id={id}
        name={name}
        type="search"
        value={text}
        maxLength={200}
        required={required}
        autoComplete="off"
        placeholder={placeholder}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onChange={(event) => { setText(event.target.value); setOpen(true); setPicked(null); }}
        onFocus={() => setOpen(true)}
        onBlur={() => { setOpen(false); setPicked(null); }}
        onKeyDown={onKeyDown}
        className={className}
      />
      {after}
      <p role="status" hidden={!status} className={`absolute top-full z-50 mt-2 rounded-card border border-edge bg-panel px-3 py-2 text-meta text-muted ${listClassName}`}>{status}</p>
      <ul ref={list} id={listId} role="listbox" aria-label={`Suggestions for ${label.toLowerCase()}`} hidden={!shown}
        className={`absolute top-full z-50 mt-2 max-h-[min(24rem,50dvh)] overflow-y-auto overscroll-contain rounded-card border border-edge bg-panel py-1 ${listClassName}`}>
        {sections.map((section) => (
          <li key={section.key} role="presentation">
            <div id={`${listId}-${section.key}`} role="presentation" className="px-3 pb-1 pt-2 text-xs font-medium text-muted">{section.label}</div>
            <ul role="group" aria-labelledby={`${listId}-${section.key}`}>
              {section.rows.map((row) => option(row, found.indexOf(row)))}
            </ul>
          </li>
        ))}
        {found.length > 0 && !pick && option(rows[rows.length - 1], rows.length - 1)}
      </ul>
    </div>
  );
}

export interface SearchBarProps {
  /** Where the form goes, with the query as `?q=`. */
  action: string;
  /** What the field searches, for screen readers: "Search the database". */
  label: string;
  placeholder?: string;
  defaultValue?: string;
  /** Unique on the page. */
  id?: string;
  /** One short line under the field: what can be typed. */
  hint?: string;
  /** Scope chips under the field (All · Items · NPCs · Quests · Objects), sent as `?in=`. */
  scopes?: boolean;
  defaultScope?: string;
  /** 40 px instead of 48, for a field that shares its row. */
  compact?: boolean;
  /** Counts a submitted search as the product event from this surface; the query text is never sent. */
  surface?: EventMap["search"]["surface"];
}

/**
 * The large search field a page leads with (48 px, full width), with instant suggestions and, on the database
 * hub, scope chips. A plain GET form underneath, so it works without JavaScript.
 */
export default function SearchBar({ action, label, placeholder, defaultValue = "", id: given, hint, scopes = false, defaultScope = "", compact = false, surface }: SearchBarProps) {
  const auto = useId();
  const id = given ?? `search-${auto.replace(/:/g, "")}`;
  const [scope, setScope] = useState(defaultScope);
  const height = compact ? "h-10" : "h-12";
  return (
    <form action={action} method="get" role="search" data-search-bar className="min-w-0" onSubmit={surface ? () => track("search", { surface }) : undefined}>
      <div className="flex min-w-0 gap-2">
        <SuggestField
          id={id}
          label={label}
          placeholder={placeholder}
          defaultValue={defaultValue}
          scope={scope}
          describedBy={hint ? `${id}-hint` : undefined}
          className={`${height} w-full min-w-0 rounded-control border border-edge bg-panel px-4 text-base text-fg placeholder:text-muted focus:border-accent focus:outline-none`}
        />
        {/* A scoped search keeps its scope when there are no chips to show it. */}
        {!scopes && defaultScope && <input type="hidden" name="in" value={defaultScope} />}
        <button type="submit" className={`btn btn-primary ${height} shrink-0`}>Search</button>
      </div>
      {scopes && (
        <fieldset className="mt-2 flex flex-wrap gap-2">
          <legend className="sr-only">Search in</legend>
          {SEARCH_SCOPES.map((s) => (
            <label key={s.value} className="cursor-pointer">
              <input type="radio" name="in" value={s.value} checked={scope === s.value} onChange={() => setScope(s.value)} className="peer sr-only" />
              <span className="ctl inline-flex items-center border border-edge px-3 text-fg-2 hover:text-fg peer-checked:border-accent peer-checked:bg-accent/[0.14] peer-checked:text-fg peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent">{scope === s.value && <Icon name="check" className="mr-1.5 shrink-0 text-accent" />}{s.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {hint && <p id={`${id}-hint`} className="mt-2 text-meta text-muted">{hint}</p>}
    </form>
  );
}
