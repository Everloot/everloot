// The words for a zone's level range, with no data import behind them, so a client component (the map view) can
// print them without dragging the game-data files and their Node modules into the browser bundle. zones.ts
// re-exports both for the server pages.

/** "Levels 20–30", "Levels 20" for one level, "Levels unknown yet" without one. */
export function zoneLevelsText(levels: { min: number; max: number } | null | undefined): string {
  if (!levels) return "Levels unknown yet";
  return `Levels ${levels.min === levels.max ? levels.min : `${levels.min}–${levels.max}`}`;
}

/** Where a zone's level range comes from, for a hover or a note beside it. */
export const ZONE_LEVELS_NOTE = "The lowest and highest level of the creatures players saw here, as 3 installs agree on them. The game files give no range.";
