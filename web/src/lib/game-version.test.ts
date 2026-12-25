import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { CURRENT_VERSION, GAME_VERSIONS } from "./game-version";

const dir = join(__dirname, "..", "data", "game-data");
const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));

describe("game versions", () => {
  test("Live, PTR and Beta, in that order; only Live is available since launch", () => {
    expect(GAME_VERSIONS.map((v) => [v.id, v.available])).toEqual([["live", true], ["ptr", false], ["beta", false]]);
    expect(CURRENT_VERSION.id).toBe("live");
  });

  test("an unavailable version has no build and says why", () => {
    for (const v of GAME_VERSIONS.filter((x) => !x.available)) {
      expect(v.build).toBeNull();
      expect(v.product).toBeNull();
      expect(v.note).toBeTruthy();
    }
    expect(GAME_VERSIONS[2].note).toContain("Nov 4, 2026");
  });

  // A build bump regenerates the layers; one left behind would show the old build under the new label.
  test("every committed game-data layer names the current build", () => {
    const want = { product: CURRENT_VERSION.product, version: CURRENT_VERSION.build };
    const stamps: [string, { product?: string; version?: string }][] = [];
    for (const file of ["client-layer.json", "client-digests.json", "spell-values.json", "client-spells.json", "client-quest-starts.json"]) stamps.push([file, read(file).build]);
    stamps.push(["build-version.json", read("build-version.json")]);
    stamps.push(["item-categories.json", read("item-categories.json").build]);
    stamps.push(["item-facets.json", read("item-facets.json").build]);
    stamps.push(["map.json", read("map.json").source]);
    for (const file of readdirSync(join(dir, "talents")).filter((f) => f.endsWith(".json"))) stamps.push([`talents/${file}`, read(`talents/${file}`).build]);
    expect(stamps.length).toBeGreaterThan(10);
    for (const [file, stamp] of stamps) expect({ file, product: stamp.product, version: stamp.version }, file).toEqual({ file, ...want });
    const raid = readdirSync(dir).filter((f) => /^raid-.*\.json$/.test(f));
    expect(raid).toEqual([`raid-${CURRENT_VERSION.build}.json`]);
    expect(read(raid[0]).build).toBe(CURRENT_VERSION.build);
  });
});

test("build-version readers do not pull the full client layer into their import graph", () => {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/(?:from\s+|import\s*)["']([^"']+)["']/g)) {
      const spec = match[1];
      if (!spec.startsWith("@/") && !spec.startsWith(".")) continue;
      const target = spec.startsWith("@/") ? join(__dirname, "..", spec.slice(2)) : join(file, "..", spec);
      expect(target).not.toContain("client-layer.json");
      if (!target.endsWith(".json")) visit(`${target}.ts`);
    }
  };
  for (const name of ["game-version", "build-versions"]) visit(join(__dirname, `${name}.ts`));
});
