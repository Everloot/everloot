import guide from "../../web/src/data/game-data/client-profession-guide.json" with { type: "json" };
import { artisanCooking } from "./cooking-training.js";

const rankStops = guide.rankStops["185"] as Parameters<typeof artisanCooking>[0];
const artisan = artisanCooking(rankStops);

export const ARTISAN_COOKING = artisan ? { ...artisan, source: guide.source } : null;
export const COOKING_EVIDENCE_LICENSE = guide.license;
