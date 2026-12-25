import type { ClientHoliday, HolidayStart } from "@kb/client-holidays";
import type { ClientPetFamily } from "@kb/client-pet-families";
import { CLIENT_HOLIDAYS } from "@/data/game-data/client-holidays";
import { CLIENT_PET_FAMILIES } from "@/data/game-data/client-pet-families";
import { idSegment } from "./completion-lists";

// The holidays and world events, and the hunter pet families, the game files list. Both are labelled found in game
// files, unconfirmed: no player report confirms either yet.

export const holidayHref = (id: number, name: string) => `/database/holidays/${idSegment(id, name)}`;
export const petFamilyHref = (id: number, name: string) => `/database/pet-families/${idSegment(id, name)}`;

function read<T>(rows: () => T[]): T[] | null {
  try { return rows(); } catch { return null; }
}
/** Every named holiday in id order; null when the file could not be read. */
export const holidayEntries = (): ClientHoliday[] | null => read(() => CLIENT_HOLIDAYS.holidays);
export const petFamilyEntries = (): ClientPetFamily[] | null => read(() => CLIENT_PET_FAMILIES.families);
export const holidaysBuild = (): string | null => read(() => [CLIENT_HOLIDAYS.build.version])?.[0] ?? null;
export const petFamiliesBuild = (): string | null => read(() => [CLIENT_PET_FAMILIES.build.version])?.[0] ?? null;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const clock = (s: HolidayStart) => `${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}`;

/** A start as a page says it, in server time: "Every year on 15 December at 06:00", "Every Sunday at 14:00", "6 January 2025 at 04:00". */
export function startLabel(s: HolidayStart): string {
  if (s.weekday !== undefined && s.month === undefined) return `Every ${WEEKDAYS[s.weekday] ?? `weekday ${s.weekday}`} at ${clock(s)}`;
  const date = `${s.day} ${MONTHS[(s.month ?? 1) - 1]}`;
  return s.year === undefined ? `Every year on ${date} at ${clock(s)}` : `${date} ${s.year} at ${clock(s)}`;
}

/** How long it lasts: whole days when the hours divide evenly, else hours. */
export function lastsLabel(hours?: number): string | null {
  if (!hours) return null;
  if (hours % 24 === 0) return `${hours / 24} ${hours === 24 ? "day" : "days"}`;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What a page says of an event whose next date the files do not prove. */
export const NO_DATES = "Dates not confirmed";

/** The start that says when the event comes back ("every 15 December", "every Sunday"); null when the files only list single dates. */
export const repeatRule = (h: ClientHoliday): HolidayStart | null => h.starts.find((s) => s.weekday !== undefined || s.year === undefined) ?? null;

/** The place the files' own text gives an event, for the two Faires that share a name; world-events.test.tsx checks the text still says it. */
export const HOLIDAY_PLACES: Readonly<Record<number, string>> = { 263: "Elwynn Forest", 264: "Thunder Bluff" };

/** An event's name, and when another event has the same one, what the files say sets it apart: "Darkmoon Faire (Elwynn Forest)". */
export function holidayTitle(h: ClientHoliday, all: readonly ClientHoliday[] = holidayEntries() ?? []): string {
  const twins = all.filter((o) => o.id !== h.id && o.name === h.name);
  if (!twins.length) return h.name;
  const lasts = twins.some((o) => o.hours === h.hours) ? null : lastsLabel(h.hours);
  return `${h.name} (${HOLIDAY_PLACES[h.id] ?? lasts ?? `ID ${h.id}`})`;
}

// The files give server time, and the site holds no realm's time zone. These two are the ends of the clocks WoW: Forever
// realms can be on (US West to Central Europe), so an event is "running" only once it is running on both.
const REALM_ZONES = ["America/Los_Angeles", "Europe/Paris"] as const;
const clocks = REALM_ZONES.map((timeZone) => new Intl.DateTimeFormat("en-US", {
  timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
}));

/** What the clock on the wall reads in each region at `now`, as if it were UTC, to set against the files' times. */
const wallClocks = (now: Date): number[] => clocks.map((c) => {
  const p = Object.fromEntries(c.formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
});

/** The starts of an event near `wall`, oldest first: the last one, this one and the next. */
function startsNear(h: ClientHoliday, wall: number): number[] {
  const year = new Date(wall).getUTCFullYear();
  return h.starts.flatMap((s) => {
    if (s.weekday !== undefined && s.month === undefined) {
      const midnight = Math.floor(wall / DAY) * DAY;
      const sinceStart = (new Date(wall).getUTCDay() - s.weekday + 7) % 7;
      const last = midnight - sinceStart * DAY + s.hour * HOUR + s.minute * 60_000;
      return [last - 7 * DAY, last, last + 7 * DAY];
    }
    if (s.month === undefined || s.day === undefined) return [];
    const years = s.year === undefined ? [year - 1, year, year + 1] : [s.year];
    return years.map((y) => Date.UTC(y, s.month! - 1, s.day, s.hour, s.minute));
  }).sort((a, b) => a - b);
}

export type HolidayStatus =
  | { state: "running"; until: number }
  /** Started or over in one region and not the other yet. */
  | { state: "changing"; from: number; until: number }
  | { state: "next"; from: number }
  | { state: "unknown" };

/**
 * Where an event stands at `now`, by the files' own dates and length. A next date is given only by a repeat rule: a list
 * of single dates, some of them twenty years old, does not say when the event comes back.
 */
export function holidayStatus(h: ClientHoliday, now: Date): HolidayStatus {
  const walls = wallClocks(now);
  if (h.hours) {
    const length = h.hours * HOUR;
    const near = startsNear(h, Math.max(...walls));
    const inside = (from: number) => walls.filter((w) => w >= from && w < from + length).length;
    const running = near.find((from) => inside(from) === walls.length);
    if (running !== undefined) return { state: "running", until: running + length };
    const changing = near.find((from) => inside(from) > 0);
    if (changing !== undefined) return { state: "changing", from: changing, until: changing + length };
  }
  if (!repeatRule(h)) return { state: "unknown" };
  // The region furthest behind still has the start the other one is past: the Sunday contest that is over in Europe
  // opens later the same day in the US.
  const behind = Math.min(...walls);
  const next = startsNear(h, behind).find((from) => from > behind);
  return next === undefined ? { state: "unknown" } : { state: "next", from: next };
}

/** A wall-clock moment as the pages write one: "2 January 2027 at 06:00". */
function momentLabel(wall: number): string {
  const d = new Date(wall);
  return startLabel({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes() });
}

/** The status in the words of the list and the page. */
export function statusLabel(s: HolidayStatus): string {
  if (s.state === "running") return `Running now, until ${momentLabel(s.until)}`;
  if (s.state === "changing") return `Running in some regions, ${momentLabel(s.from)} to ${momentLabel(s.until)}`;
  return s.state === "next" ? momentLabel(s.from) : NO_DATES;
}
