import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { refreshGuildDirectory } from "../src/guild-directory";

const NOW = 1_800_000_000;
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const directory = (name: string, extra: object = {}) => ({
  schema: 1, asOf: "2026-12-03T00:00:00Z", capped: false, generatedAt: NOW - 60, expiresAt: NOW + 1740,
  guilds: [{ name, faction: null, membersSeen: 4, membersPublished: null, gear: null, dungeons: null, roster: [], instances: [],
    armory: { read: 18, level60: 7, itemLevel: 52.4, readAt: "2026-11-30", rosterReadAt: "2026-11-29" }, ...extra }],
});

function setup(answers: Record<string, () => Response>) {
  const dir = mkdtempSync(join(tmpdir(), "everloot-guild-directory-"));
  dirs.push(dir);
  const send = vi.fn(async (url: URL) => answers[url.searchParams.get("realm")!]!());
  const run = () => refreshGuildDirectory({ realms: ["Realm One", "Realm Two"], endpoint: "https://everloot.app", addonsDir: dir,
    current: () => true, fetch: send as unknown as typeof fetch, now: () => NOW * 1000 });
  return { run, send, file: () => readFileSync(join(dir, "EverlootGuildDirectory", "EverlootGuildDirectory.lua"), "utf8") };
}

test("the list is stamped with the site's generatedAt and a day-long expiresAt, and carries the armory figures", async () => {
  const { run, file } = setup({ "realm one": () => Response.json(directory("Ash Pact")), "realm two": () => Response.json(directory("Kinbound")) });
  await run();
  const lua = file();
  expect(lua).toContain(`["realm one"]={generatedAt=${NOW - 60},expiresAt=${NOW - 60 + 86_400},`);
  expect(lua).toContain('armory={read=18,level60=7,itemLevel=52.4,readAt="2026-11-30",rosterReadAt="2026-11-29"}');
});

test("the guild roster's own read date is optional, and refused when it is not a date", async () => {
  const older = directory("Ash Pact", { armory: { read: 18, level60: 7, itemLevel: 52.4, readAt: "2026-11-30" } });
  const unknown = directory("Kinbound", { armory: { read: 3, level60: 0, itemLevel: null, readAt: "2026-11-30", rosterReadAt: null } });
  const { run, file } = setup({ "realm one": () => Response.json(older), "realm two": () => Response.json(unknown) });
  await run();
  expect(file()).toContain('armory={read=18,level60=7,itemLevel=52.4,readAt="2026-11-30",rosterReadAt=nil}');
  expect(file()).toContain('armory={read=3,level60=0,itemLevel=nil,readAt="2026-11-30",rosterReadAt=nil}');
  const bad = directory("Bad Date", { armory: { read: 3, level60: 0, itemLevel: null, readAt: "2026-11-30", rosterReadAt: "29 Nov" } });
  const next = setup({ "realm one": () => Response.json(bad), "realm two": () => new Response(null, { status: 404 }) });
  await expect(next.run()).rejects.toThrow(/realm one: Invalid guild summary/);
});

test("a site without generatedAt or armory figures still writes, stamped now", async () => {
  const old = directory("Ash Pact") as Record<string, unknown>;
  delete old.generatedAt;
  delete (old.guilds as Record<string, unknown>[])[0]!.armory;
  const { run, file } = setup({ "realm one": () => Response.json(old), "realm two": () => new Response(null, { status: 404 }) });
  await run();
  expect(file()).toContain(`["realm one"]={generatedAt=${NOW},expiresAt=${NOW + 86_400},`);
  expect(file()).toContain("armory=nil");
});

test("a 429 keeps each realm's last list, stops the asking and still writes the file", async () => {
  const answers: Record<string, () => Response> = { "realm one": () => Response.json(directory("Ash Pact")), "realm two": () => Response.json(directory("Kinbound")) };
  const { run, send, file } = setup(answers);
  await run();
  answers["realm one"] = () => new Response(null, { status: 429 });
  answers["realm two"] = () => Response.json(directory("Never Asked"));
  send.mockClear();
  await expect(run()).rejects.toThrow(/realm one: HTTP 429; realm two: not asked after HTTP 429/);
  expect(send).toHaveBeenCalledTimes(1);
  expect(file()).toContain('name="Ash Pact"');
  expect(file()).toContain('name="Kinbound"');
  expect(file()).not.toContain("Never Asked");
  // A later run with answers replaces the kept lists; a realm that fails another way keeps its own.
  answers["realm one"] = () => new Response("not json");
  answers["realm two"] = () => Response.json(directory("Fresh Guild"));
  await expect(run()).rejects.toThrow(/realm one:/);
  expect(file()).toContain('name="Ash Pact"');
  expect(file()).toContain('name="Fresh Guild"');
  expect(file()).not.toContain("Kinbound");
});

test("a realm that keeps answering 429 with a long Retry-After does not starve the realms after it", async () => {
  const realms = ["Realm 1", "Realm 2", "Realm 3", "Realm 4", "Realm 5", "Realm 6"];
  const dir = mkdtempSync(join(tmpdir(), "everloot-guild-directory-"));
  dirs.push(dir);
  const asked: string[] = [];
  const sleep = vi.fn(async () => {});
  const send = vi.fn(async (url: URL) => {
    const realm = url.searchParams.get("realm")!;
    asked.push(realm);
    return realm === "realm 2" ? new Response(null, { status: 429, headers: { "Retry-After": "120" } }) : Response.json(directory(`Guild ${realm.slice(-1)}`));
  });
  const run = () => refreshGuildDirectory({ realms, endpoint: "https://everloot.app", addonsDir: dir, current: () => true,
    fetch: send as unknown as typeof fetch, now: () => NOW * 1000, sleep });
  await expect(run()).rejects.toThrow(/realm 2: HTTP 429; realm 3: not asked after HTTP 429/);
  expect(asked).toEqual(["realm 1", "realm 2"]);
  // The next run starts from the first realm the last one did not ask, so every realm is refreshed within two runs.
  asked.length = 0;
  await expect(run()).rejects.toThrow(/realm 2: HTTP 429/);
  expect(asked).toEqual(["realm 3", "realm 4", "realm 5", "realm 6", "realm 1", "realm 2"]);
  const lua = readFileSync(join(dir, "EverlootGuildDirectory", "EverlootGuildDirectory.lua"), "utf8");
  for (const n of [1, 3, 4, 5, 6]) expect(lua).toContain(`name="Guild ${n}"`);
  asked.length = 0;
  await expect(run()).rejects.toThrow(/realm 2: HTTP 429/);
  expect(asked[0]).toBe("realm 3");
  // A 120-second wait is never slept within a run.
  expect(sleep).not.toHaveBeenCalled();
});

test("a short Retry-After is waited out and the realm asked once more", async () => {
  let first = true;
  const dir = mkdtempSync(join(tmpdir(), "everloot-guild-directory-"));
  dirs.push(dir);
  const sleep = vi.fn(async () => {});
  const send = vi.fn(async (url: URL) => {
    if (url.searchParams.get("realm") === "realm one" && first) {
      first = false;
      return new Response(null, { status: 429, headers: { "Retry-After": "5" } });
    }
    return Response.json(directory(`Guild of ${url.searchParams.get("realm")}`));
  });
  await refreshGuildDirectory({ realms: ["Realm One", "Realm Two"], endpoint: "https://everloot.app", addonsDir: dir, current: () => true,
    fetch: send as unknown as typeof fetch, now: () => NOW * 1000, sleep });
  expect(sleep).toHaveBeenCalledWith(5000);
  expect(send).toHaveBeenCalledTimes(3);
  const lua = readFileSync(join(dir, "EverlootGuildDirectory", "EverlootGuildDirectory.lua"), "utf8");
  expect(lua).toContain('name="Guild of realm one"');
  expect(lua).toContain('name="Guild of realm two"');
});

test("a retry after a short Retry-After that throws stops the run, and the next run starts after that realm", async () => {
  const realms = ["Realm 1", "Realm 2", "Realm 3"];
  const dir = mkdtempSync(join(tmpdir(), "everloot-guild-directory-"));
  dirs.push(dir);
  const asked: string[] = [];
  let throttled = true;
  const send = vi.fn(async (url: URL) => {
    const realm = url.searchParams.get("realm")!;
    asked.push(realm);
    if (realm === "realm 1" && throttled) {
      if (asked.filter((r) => r === "realm 1").length === 1) return new Response(null, { status: 429, headers: { "Retry-After": "5" } });
      throw new TypeError("fetch failed");
    }
    return Response.json(directory(`Guild ${realm.slice(-1)}`));
  });
  const run = () => refreshGuildDirectory({ realms, endpoint: "https://everloot.app", addonsDir: dir, current: () => true,
    fetch: send as unknown as typeof fetch, now: () => NOW * 1000, sleep: async () => {} });
  await expect(run()).rejects.toThrow(/realm 1: fetch failed; realm 2: not asked after HTTP 429; realm 3: not asked after HTTP 429/);
  expect(asked).toEqual(["realm 1", "realm 1"]);
  throttled = false;
  asked.length = 0;
  await run();
  expect(asked).toEqual(["realm 2", "realm 3", "realm 1"]);
});
