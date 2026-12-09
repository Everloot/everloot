import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { linkedInventory, savedInventory, sendInventory } from "../src/inventory-sender";
import { createSentState } from "../src/sent-state";

const KEY = "0a1b2c3d";
const AT = Date.parse("2026-12-07T18:00:00Z");
const GRANTED = new Date(AT - 60_000).toISOString();
const IDENTITY = { name: "Jaina", realm: "Forever Pioneer", installId: "abcd-1234-ef56-7890", characterKey: KEY };
const OBSERVED = AT / 1000 - 1;
const save = () => ({
  installId: IDENTITY.installId,
  inventoryCapture: true,
  records: { character_link: [{ ...IDENTITY, completionKey: KEY, guid: "must-stay-local" }] },
  inventory: {
    [KEY]: {
      bags: { complete: true, observedAt: OBSERVED, serverClock: true, items: { 2589: 3 }, bagNote: "must-stay-local" },
      bank: { complete: true, observedAt: OBSERVED, serverClock: true, items: [] },
      mail: { complete: true, observedAt: OBSERVED, items: { 99: 1 } },
    },
    ffffffff: { bags: { complete: true, observedAt: OBSERVED, items: { 22: 1 } } },
  },
});
const options = { endpoint: "https://everloot.example", key: "evl_123", now: () => AT };

function server(grantedAt: string | null, status = 200) {
  const bodies: unknown[] = [];
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    return "locations" in body
      ? Response.json({ grantedAt, outcomes: { bags: "stored", bank: "stored" } })
      : Response.json({ grantedAt }, { status });
  });
  return { fetch: fetcher, bodies };
}

test("sends only link identity before consent and only approved bag and bank counts after consent", async () => {
  const remote = server(GRANTED);
  await sendInventory(linkedInventory(save()), { ...options, fetch: remote.fetch });
  expect(remote.fetch.mock.calls[0]?.[0]).toBe("https://everloot.example/api/me/characters/inventory");
  const capturedAt = new Date(OBSERVED * 1000).toISOString();
  expect(remote.bodies).toEqual([IDENTITY, {
    ...IDENTITY, grantedAt: GRANTED,
    locations: [
      { location: "bags", capturedAt, items: [{ itemId: 2589, count: 3 }] },
      { location: "bank", capturedAt, items: [] },
    ],
  }]);
});

test("does not send counts before a fresh grant or after the account or save changes", async () => {
  for (const [grant, status, current] of [
    [null, 200, () => true],
    [GRANTED, 403, () => true],
    [new Date(AT).toISOString(), 200, () => true],
    [GRANTED, 200, (() => { let first = true; return () => { const yes = first; first = false; return yes; }; })()],
  ] as const) {
    const remote = server(grant, status);
    await sendInventory(linkedInventory(save()), { ...options, fetch: remote.fetch, current });
    expect(remote.bodies).toEqual([IDENTITY]);
  }
});

test("no key or local capture consent means no network request", async () => {
  const remote = server(GRANTED);
  await sendInventory(linkedInventory(save()), { ...options, key: null, fetch: remote.fetch });
  await sendInventory(linkedInventory({ ...save(), inventoryCapture: false }), { ...options, fetch: remote.fetch });
  expect(remote.bodies).toEqual([]);
});

test("a local-clock snapshot remains visible locally and cannot pick up a later cloud grant", async () => {
  const db = save();
  const bags = db.inventory[KEY].bags;
  const bank = db.inventory[KEY].bank;
  bags.serverClock = false;
  bank.serverClock = false;
  bags.observedAt = AT / 1_000 + 60;
  expect(savedInventory(db.inventory[KEY]).map(({ location }) => location)).toEqual(["bags", "bank"]);
  const remote = server(new Date(AT).toISOString());
  await sendInventory(linkedInventory(db), { ...options, fetch: remote.fetch });
  expect(remote.bodies).toEqual([]);
});

test("ignores incomplete or malformed locations instead of deleting their prior captures", async () => {
  const db = save();
  const invalid = {
    ...db,
    inventory: {
      [KEY]: {
        bags: { complete: false, observedAt: OBSERVED, items: {} },
        bank: { complete: true, observedAt: OBSERVED, items: { 2589: -9 } },
      },
    },
  };
  const remote = server(GRANTED);
  await sendInventory(linkedInventory(invalid), { ...options, fetch: remote.fetch });
  expect(remote.bodies).toEqual([]);
});

test("a capture is retried without a matching receipt, then stays settled until its contents change", async () => {
  const path = mkdtempSync(join(tmpdir(), "everloot-stock-receipt-"));
  try {
    const state = createSentState(join(path, "sent.json"));
    const miss = vi.fn<typeof fetch>(async (_url, init) =>
      Response.json(JSON.parse(String(init?.body)).locations ? { grantedAt: null } : { grantedAt: GRANTED }));
    const captures = linkedInventory(save());
    expect(await sendInventory(captures, { ...options, fetch: miss, state })).toBe(0);
    const remote = server(GRANTED);
    expect(await sendInventory(captures, { ...options, fetch: remote.fetch, state })).toBe(2);
    expect(await sendInventory(captures, { ...options, fetch: remote.fetch, state })).toBe(0);
    expect(remote.bodies).toHaveLength(2);
  } finally { rmSync(path, { recursive: true, force: true }); }
});

test("rate limiting pauses further preflights for the same account until its retry time", async () => {
  const path = mkdtempSync(join(tmpdir(), "everloot-stock-wait-"));
  try {
    const state = createSentState(join(path, "sent.json"));
    const limited = vi.fn<typeof fetch>(async () => new Response(null, { status: 429, headers: { "retry-after": "60" } }));
    const send = (now: number) => sendInventory(linkedInventory(save()), { ...options, fetch: limited, state, now: () => now });
    await send(AT);
    await send(AT + 30_000);
    expect(limited).toHaveBeenCalledTimes(1);
    await send(AT + 60_000);
    expect(limited).toHaveBeenCalledTimes(2);
  } finally { rmSync(path, { recursive: true, force: true }); }
});

test("ungranted captures cannot use every quota window ahead of an opted-in character", async () => {
  const path = mkdtempSync(join(tmpdir(), "everloot-stock-fairness-"));
  try {
    const state = createSentState(join(path, "sent.json"));
    const [stock] = linkedInventory(save());
    const denied = Array.from({ length: 20 }, (_, i) => ({ ...stock!, characterKey: i.toString(16).padStart(8, "0") }));
    const requests: { characterKey: string; locations?: unknown[] }[] = [];
    let count = 0;
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      requests.push(body);
      if (++count > 20) return new Response(null, { status: 429, headers: { "retry-after": "3600" } });
      if (body.characterKey !== KEY) return Response.json({ grantedAt: null });
      return Response.json(body.locations ? { grantedAt: GRANTED, outcomes: { bags: "stored", bank: "stored" } } : { grantedAt: GRANTED });
    });
    const send = (now: number) => sendInventory([...denied, stock!], { ...options, fetch, state, now: () => now });
    expect(await send(AT)).toBe(0);
    expect(requests).toHaveLength(21);
    expect(requests.every((body) => body.locations === undefined)).toBe(true);
    count = 0;
    expect(await send(AT + 3_600_000)).toBe(2);
    expect(requests.slice(21).map((body) => [body.characterKey, body.locations?.length])).toEqual([[KEY, undefined], [KEY, 2]]);
  } finally { rmSync(path, { recursive: true, force: true }); }
});

test("a fresh capture rechecks consent despite an earlier denied snapshot", async () => {
  const path = mkdtempSync(join(tmpdir(), "everloot-stock-fresh-grant-"));
  try {
    const state = createSentState(join(path, "sent.json"));
    const captures = linkedInventory(save());
    const absent = server(null);
    await sendInventory(captures, { ...options, fetch: absent.fetch, state });
    await sendInventory(captures, { ...options, fetch: absent.fetch, state });
    expect(absent.bodies).toEqual([IDENTITY]);

    const db = save();
    db.inventory[KEY].bags.observedAt = AT / 1_000 + 1;
    const granted = server(new Date(AT).toISOString());
    expect(await sendInventory(linkedInventory(db), { ...options, fetch: granted.fetch, state, now: () => AT + 2_000 })).toBe(1);
    expect(granted.bodies).toHaveLength(2);
    expect(granted.bodies[1]).toMatchObject({ locations: [{ location: "bags" }] });
  } finally { rmSync(path, { recursive: true, force: true }); }
});
