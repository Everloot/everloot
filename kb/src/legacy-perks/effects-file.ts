import { z } from "zod";
import type { LegacyPerkCatalog } from "./catalog.js";

export const LEGACY_EFFECTS_FILE = "legacy-perk-effects.json";
export const LEGACY_EFFECTS_SCHEMA = "everloot.legacy-perk-effects/1";
const Text = z.object({ text: z.string(), unresolved: z.array(z.string()) });

export const LegacyEffectsFile = z.object({
  schema: z.literal(LEGACY_EFFECTS_SCHEMA),
  build: z.object({ version: z.string(), buildConfig: z.string() }),
  spells: z.record(z.string().regex(/^\d+$/), z.object({
    spellId: z.number().int().positive(),
    description: Text,
    ranks: z.array(Text).optional(),
  })),
});
export type LegacyEffectsFile = z.infer<typeof LegacyEffectsFile>;

export const legacyEffectsFolder = (build: LegacyPerkCatalog["build"]) =>
  `${build.product}-${build.buildId}-${build.buildConfig.slice(0, 8)}`;
