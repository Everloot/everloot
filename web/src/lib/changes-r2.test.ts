import { afterEach, expect, it, vi } from "vitest";
import { forgetTimeline, loadTimeline, buildTimeline, groupAnnouncements, manualEntries, timelineDegraded } from "./changes";
import posts from "../../../kb/changes/blue-posts.json";
import builds from "../../../kb/changes/builds.json";
import manual from "../../../kb/curated/manual-changes.json";
import type { BlueStore } from "@kb/blue-posts";
import { latestForeverBuild } from "./changes-facts";
import { FOREVER_PRODUCTS } from "@kb/ecosystem";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); forgetTimeline(); });

const bundled = () => groupAnnouncements([...buildTimeline((posts as unknown as BlueStore).posts, builds.builds), ...manualEntries(manual)]);
it("withholds the unverified source seed rather than publishing unsupported claims", () => {
  expect(manual.entries).toEqual([]);
});
// The Forever build Everloot saw most recently, from any Forever product (the beta too), read from the build list,
// so a new build or patch changes no line here. Same rule as latestForeverBuild: a version counts once, at its first
// sighting by any Forever product, so the beta listing an older build again does not make that build the latest.
const firstSighting = new Map<string, string>();
for (const b of builds.builds) {
  if (!FOREVER_PRODUCTS.has(b.product)) continue;
  const seen = firstSighting.get(b.version);
  if (seen === undefined || b.firstSeen < seen) firstSighting.set(b.version, b.firstSeen);
}
const newestForever = [...firstSighting].sort(([, a], [, b]) => b.localeCompare(a))[0]?.[0];
it("retains the most recently seen Forever build as the latest Forever build with live posts and on fallback", async () => {
  expect(newestForever).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
  vi.stubEnv("R2_ACCOUNT_ID", "");
  const fallback = await loadTimeline();
  expect(latestForeverBuild(fallback)?.version).toBe(newestForever);
  forgetTimeline();
  configure();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ posts: [] })));
  const live = await loadTimeline();
  expect(live.filter((e) => e.type === "build")).toEqual(fallback.filter((e) => e.type === "build"));
  expect(latestForeverBuild(live)?.version).toBe(newestForever);
});
function configure() {
  for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) vi.stubEnv(key, "test");
}

it("uses bundled posts without R2 configuration", async () => {
  vi.stubEnv("R2_ACCOUNT_ID", "");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect(await loadTimeline()).toEqual(bundled());
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(["network", "http", "json"])("falls back when the R2 read fails: %s", async (failure) => {
  configure();
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (failure === "network") throw new Error("offline");
    return new Response(failure === "json" ? "invalid" : "unavailable", { status: failure === "http" ? 503 : 200 });
  }));
  expect(await loadTimeline()).toEqual(bundled());
});

// The deploy's build has no R2 settings: a page drawn from the bundled posts must say so (lib/degraded-render.ts).
it("says the timeline is degraded when it is the bundled posts, and not when the store answered", async () => {
  vi.stubEnv("R2_ACCOUNT_ID", "");
  expect(await timelineDegraded()).toBe(true);
  forgetTimeline();
  configure();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("unavailable", { status: 503 })));
  expect(await timelineDegraded()).toBe(true);
  forgetTimeline();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ posts: [] })));
  expect(await timelineDegraded()).toBe(false);
});

it("reads R2 posts through the blue tagged fetch cache", async () => {
  configure();
  const fetcher = vi.fn(async () => Response.json({ posts: [] }));
  vi.stubGlobal("fetch", fetcher);
  expect(await loadTimeline()).toEqual(groupAnnouncements([...buildTimeline([], builds.builds), ...manualEntries(manual)]));
  expect(fetcher).toHaveBeenCalledWith(expect.any(Request), { next: { tags: ["blue"], revalidate: 600 } });
});

it("keeps one timeline per instance for a minute instead of reading and parsing the posts on every call", async () => {
  configure();
  const fetcher = vi.fn(async () => Response.json({ posts: [] }));
  vi.stubGlobal("fetch", fetcher);
  const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  try {
    const first = await loadTimeline();
    expect(await loadTimeline()).toBe(first);
    expect(fetcher).toHaveBeenCalledOnce();
    now.mockReturnValue(1_000_000 + 60_000);
    expect(await loadTimeline()).not.toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    now.mockRestore();
  }
});
