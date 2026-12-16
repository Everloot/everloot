import { expect, it } from "vitest";
import { buildTimeline } from "@kb/changes";
import { latestBuildLine, latestForeverBuild } from "./changes-facts";

// Example builds for the test, not game data.
const build = (product: string, version: string, firstSeen: string) => ({
  key: `${product}:${version}`, product, version, buildId: Number(version.split(".")[3]), firstSeen, lastSeen: firstSeen,
});

it("takes a newer sighting with a higher patch and a lower build number as the latest Forever build", () => {
  const timeline = buildTimeline([], [
    build("wowf", "1.60.1.71427", "2026-12-14T23:15:53.963Z"),
    build("wow_classic_beta", "1.60.2.71347", "2026-12-16T07:58:04.669Z"),
  ]);
  expect(latestForeverBuild(timeline)?.version).toBe("1.60.2.71347");
  expect(latestBuildLine(timeline)).toBe("Latest build: WoW: Forever 1.60.2.71347, first seen by Everloot on Dec 16, 2026.");
});

it("follows the most recent sighting, not the highest version", () => {
  const timeline = buildTimeline([], [
    build("wow_classic_beta", "1.60.2.71347", "2026-12-16T07:58:04.669Z"),
    build("wowf", "1.60.1.71500", "2026-12-18T10:00:00.000Z"),
  ]);
  expect(latestForeverBuild(timeline)?.version).toBe("1.60.1.71500");
});

it("ignores builds of other games", () => {
  const timeline = buildTimeline([], [
    build("wowf", "1.60.1.71427", "2026-12-14T23:15:53.963Z"),
    build("wow_classic_era", "1.15.9.71500", "2026-12-16T07:58:04.669Z"),
  ]);
  expect(latestForeverBuild(timeline)?.version).toBe("1.60.1.71427");
});
