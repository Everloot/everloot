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
    armory: { read: 18, level60: 7, itemLevel: 52.4, readAt: "2026-11-30" }, ...extra }],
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
  expect(lua).toContain('armory={read=18,level60=7,itemLevel=52.4,readAt="2026-11-30"}');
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
