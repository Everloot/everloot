import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { adler32 } from "../../companion/src/bridge/lua";
import { ACCOUNT_KEY_FILE } from "../src/main/account";
import { listBackups } from "../src/main/backups";
import { companionJobs } from "../src/main/jobs";
import { defaultSettings } from "../src/main/settings";

test("an upload keeps a local backup even when the site cannot be reached", async () => {
  const d = mkdtempSync(join(tmpdir(), "everloot-offline-backup-"));
  const file = join(d, "Everloot.lua");
  const text = `EverlootDB = { version = "0.3.12", installId = "abcd-1234-ef56-7890", records = { loot = {
    { eventId = "epoch:1", capturedAt = "2026-10-27T00:00:00Z", sourceNpcId = 42, sourceEvidence = "loot-api", items = { { itemId = 5, count = 1 } } },
  } } }`;
  writeFileSync(file, text);
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  try {
    const data = join(d, "data");
    await expect(companionJobs(data, defaultSettings).deps.upload(file)).rejects.toThrow();
    const backups = listBackups(data);
    expect(backups).toHaveLength(1);
    expect(readFileSync(backups[0].file, "utf8")).toBe(text);
  } finally { vi.unstubAllGlobals(); rmSync(d, { recursive: true, force: true }); }
});

test("a save upload syncs the linked character's PvP kill once without sending the opponent", async () => {
  const d = mkdtempSync(join(tmpdir(), "everloot-job-pvp-"));
  const file = join(d, "Everloot.lua"), data = join(d, "data");
  const guid = "Player-1-000A", installId = "abcd-1234-ef56-7890";
  const characterKey = adler32(`${installId}:${guid}`).toString(16).padStart(8, "0");
  const at = Math.floor(Date.now() / 1000) - 10;
  const linkId = "1a431a76-df56-44ee-b2e8-80d557c1de32";
  const historyPath = "/api/me/characters/combat-history";
  const appendPath = `/api/me/characters/links/${linkId}/combat-history`;
  const requests: unknown[] = [];
  writeFileSync(file, `EverlootDB = { version = "0.3.40", installId = "${installId}",
    records = { character_link = {{ guid = "${guid}", name = "Jaina", realm = "Forever", completionKey = "${characterKey}" }} },
    worldPvP = { ["${guid}"] = {{ id = 7, opponent = "Private opponent", capturedAt = ${at} }} } }`);
  mkdirSync(data);
  writeFileSync(join(data, ACCOUNT_KEY_FILE), `evl_${"ab".repeat(32)}`);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path !== historyPath && path !== appendPath) return Response.json({}, { status: 404 });
    requests.push(JSON.parse(String(init?.body)));
    return path === historyPath ? Response.json({ linkId, enabled: true, revision: 1, acceptAfter: null })
      : Response.json({ stored: 1, duplicate: 0, older: 0 });
  }));
  try {
    await expect(companionJobs(data, defaultSettings).deps.upload(file)).resolves.toContain("synced 1 private PvP entry");
    await companionJobs(data, defaultSettings).deps.upload(file);
    expect(requests).toEqual([{ installId, characterKey, name: "Jaina", realm: "Forever" }, {
      revision: 1, sourceRef: { installId, characterKey },
      entries: [{ sourceId: expect.stringMatching(/^[a-f0-9]{64}$/), kind: "world-pvp-kill", killingBlows: 1,
        observedAt: new Date(at * 1000).toISOString() }],
    }]);
  } finally { vi.unstubAllGlobals(); rmSync(d, { recursive: true, force: true }); }
});

test("the upload job checks the linked character's inventory grant before sending only bag and bank stock", async () => {
  const d = mkdtempSync(join(tmpdir(), "everloot-job-stock-"));
  const file = join(d, "Everloot.lua"), data = join(d, "data");
  const at = Math.floor(Date.now() / 1000);
  const grantedAt = new Date((at - 60) * 1000).toISOString();
  const requests: unknown[] = [];
  writeFileSync(file, `EverlootDB = { version = "0.3.40", installId = "abcd-1234-ef56-7890", inventoryCapture = true,
    records = { character_link = {{ name = "Jaina", realm = "Forever Pioneer", completionKey = "0a1b2c3d" }} },
    inventory = { ["0a1b2c3d"] = {
      bags = { complete = true, observedAt = ${at}, serverClock = true, items = { [2589] = 3 } },
      mail = { complete = true, observedAt = ${at}, items = { [9999] = 5 } },
    } } }`);
  mkdirSync(data);
  writeFileSync(join(data, ACCOUNT_KEY_FILE), `evl_${"ab".repeat(32)}`);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path !== "/api/me/characters/inventory") return Response.json({}, { status: 404 });
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    return "locations" in body ? Response.json({ grantedAt, outcomes: { bags: "stored" } }) : Response.json({ grantedAt });
  }));
  try {
    await expect(companionJobs(data, defaultSettings).deps.upload(file)).resolves.toContain("inventory sync");
    const identity = { name: "Jaina", realm: "Forever Pioneer", installId: "abcd-1234-ef56-7890", characterKey: "0a1b2c3d" };
    expect(requests).toEqual([identity, {
      ...identity, grantedAt, locations: [{ location: "bags", capturedAt: new Date(at * 1000).toISOString(), items: [{ itemId: 2589, count: 3 }] }],
    }]);
  } finally { vi.unstubAllGlobals(); rmSync(d, { recursive: true, force: true }); }
});

test.each(["switches account", "signs out"])("no stock is sent if the player %s while consent is being checked", async (change) => {
  const d = mkdtempSync(join(tmpdir(), "everloot-job-stale-consent-"));
  const file = join(d, "Everloot.lua"), data = join(d, "data"), keyPath = join(data, ACCOUNT_KEY_FILE);
  const at = Math.floor(Date.now() / 1000);
  const grantedAt = new Date((at - 60) * 1000).toISOString();
  const requests: Record<string, unknown>[] = [];
  let answerConsent!: (response: Response) => void;
  let markChecking!: () => void;
  const consent = new Promise<Response>((resolve) => { answerConsent = resolve; });
  const checking = new Promise<void>((resolve) => { markChecking = resolve; });
  writeFileSync(file, `EverlootDB = { version = "0.3.40", installId = "abcd-1234-ef56-7890", inventoryCapture = true,
    records = { character_link = {{ name = "Jaina", realm = "Forever Pioneer", completionKey = "0a1b2c3d" }} },
    inventory = { ["0a1b2c3d"] = { bags = { complete = true, observedAt = ${at}, serverClock = true, items = { [2589] = 3 } } } }
  }`);
  mkdirSync(data);
  writeFileSync(keyPath, `evl_${"ab".repeat(32)}`);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    if (new URL(String(input)).pathname !== "/api/me/characters/inventory") return Response.json({}, { status: 404 });
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    if ("locations" in body) return Response.json({ grantedAt, outcomes: { bags: "stored" } });
    markChecking();
    return consent;
  }));
  try {
    const upload = companionJobs(data, defaultSettings).deps.upload(file);
    await Promise.race([checking, upload.then(() => { throw new Error("Upload finished before the consent check"); })]);
    if (change === "signs out") rmSync(keyPath);
    else writeFileSync(keyPath, `evl_${"cd".repeat(32)}`);
    answerConsent(Response.json({ grantedAt }));
    await upload;
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toHaveProperty("locations");
  } finally { vi.unstubAllGlobals(); rmSync(d, { recursive: true, force: true }); }
});

test("a key briefly swapped after link sync cannot send inventory under another account", async () => {
  const d = mkdtempSync(join(tmpdir(), "everloot-job-captured-key-"));
  const file = join(d, "Everloot.lua"), data = join(d, "data"), keyPath = join(data, ACCOUNT_KEY_FILE);
  const originalKey = `evl_${"ab".repeat(32)}`, anotherKey = `evl_${"cd".repeat(32)}`;
  const at = Math.floor(Date.now() / 1000);
  const grantedAt = new Date((at - 60) * 1000).toISOString();
  const requests: Record<string, unknown>[] = [];
  let restoreOriginal = false;
  writeFileSync(file, `EverlootDB = { version = "0.3.40", installId = "abcd-1234-ef56-7890", inventoryCapture = true,
    records = {
      character_link = {{ name = "Jaina", realm = "Forever Pioneer", completionKey = "0a1b2c3d" }},
      lockout_owned = {{ characterKey = "0a1b2c3d", class = "MAGE", level = 60, instance = "Molten Core", bossesKilledCount = 1,
        bossesTotal = 10, resetAt = "2099-01-01T12:00:00Z", capturedAt = "${grantedAt}" }}
    },
    inventory = { ["0a1b2c3d"] = { bags = { complete = true, observedAt = ${at}, serverClock = true, items = { [2589] = 3 } } } }
  }`);
  mkdirSync(data);
  writeFileSync(keyPath, originalKey);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/me/characters/sync") {
      writeFileSync(keyPath, anotherKey);
      restoreOriginal = true;
    }
    if (path !== "/api/me/characters/inventory") return Response.json({}, { status: 404 });
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    return "locations" in body ? Response.json({ grantedAt, outcomes: { bags: "stored" } }) : Response.json({ grantedAt });
  }));
  try {
    const jobs = companionJobs(data, () => {
      if (restoreOriginal) {
        restoreOriginal = false;
        writeFileSync(keyPath, originalKey);
      }
      return defaultSettings();
    });
    await jobs.deps.upload(file);
    expect(requests.some((request) => "locations" in request)).toBe(false);
  } finally { vi.unstubAllGlobals(); rmSync(d, { recursive: true, force: true }); }
});
