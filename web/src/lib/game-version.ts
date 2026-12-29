import build from "@/data/game-data/build-version.json";
import { LAUNCH } from "@/data/wow-forever";
import { utcDay } from "./time";

/**
 * The game versions the site knows, Live / PTR / Beta as on WoWDB. One list: the header label, the
 * tests and the docs (docs/ASSETS.md, "Adding a product or build") all start here. The Live build is
 * read from the committed game-data layers, so a build bump is one regenerated file, not an edit here.
 * Blizzard runs no PTR or Beta for Forever today; each becomes available by filling in its product and
 * build below.
 */
export type GameVersionId = "live" | "ptr" | "beta";

export interface GameVersion {
  id: GameVersionId;
  label: string;
  /** Blizzard's product code; null while none exists. */
  product: string | null;
  /** The build the site's game-file layers come from, "1.60.1.70450"; null while there is none. */
  build: string | null;
  available: boolean;
  /** Why it cannot be chosen yet. */
  note: string | null;
}

const layer = build;

export const GAME_VERSIONS: readonly GameVersion[] = [
  { id: "live", label: "Live", product: layer.product, build: layer.version, available: true, note: null },
  { id: "ptr", label: "PTR", product: null, build: null, available: false, note: "None running" },
  // The beta was WoW: Forever's own product (wowf) before launch, the same product Live reads now.
  { id: "beta", label: "Beta", product: null, build: null, available: false, note: `None running since launch, ${utcDay(LAUNCH.date)}` },
];

/** The version the site shows its game-file data for: the first available one, in Live, PTR, Beta order. */
export const CURRENT_VERSION: GameVersion = GAME_VERSIONS.find((v) => v.available) ?? GAME_VERSIONS[GAME_VERSIONS.length - 1];
