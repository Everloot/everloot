import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { parseEverlootLua } from "../../web/src/lib/sv-parse";
import { createSentState } from "../src/sent-state";
import { sendSync } from "../src/sync-sender";
import { uploadFile } from "../src/uploader";

// The addon's to-do list (addon/modules/todo.lua) is in EverlootDB.todo, beside the records an upload reads. One entry's
// text looks like the start of a saved file, which must stay text.
const KEY = "0a1b2c3d";
const TODO = `["todo"] = {
["${KEY}"] = {
["next"] = 4,
["entries"] = {
{ ["kind"] = "text", ["text"] = "MARKTEXT EverlootDB = { [\\"records\\"] = { [\\"loot\\"] = {} } }" },
{ ["kind"] = "boss", ["encounterId"] = 901, ["name"] = "MARKBOSS", ["kills"] = 1, ["after"] = "2026-10-30T10:00:00Z" },
{ ["kind"] = "quest", ["questId"] = 77, ["name"] = "MARKQUEST", ["done"] = true, ["auto"] = true },
},
},
},
`;
const file = (todo: string) => `EverlootDB = {
["version"] = "0.3.47",
["installId"] = "abcd-1234-ef56-7890",
${todo}["records"] = {
["loot"] = {
{ ["eventId"] = "epoch:1", ["capturedAt"] = "2026-10-09T00:00:00Z", ["sourceNpcId"] = 42, ["sourceEvidence"] = "loot-api", ["items"] = {{ ["itemId"] = 5, ["count"] = 1 }} },
},
["character_link"] = {
{ ["eventId"] = "character_link:1", ["capturedAt"] = "2026-11-01T18:00:00Z", ["code"] = "EL-AAAA-01", ["name"] = "Samplechar", ["realm"] = "Forever", ["race"] = "Orc", ["class"] = "SHAMAN", ["level"] = 24, ["faction"] = "Horde", ["guid"] = "Player-1-0A1B2C3D", ["completionKey"] = "${KEY}" },
},
["boss_kill_owned"] = {
{ ["capturedAt"] = "2026-11-05T10:00:00Z", ["characterKey"] = "${KEY}", ["encounterId"] = 901, ["instanceMapId"] = 36, ["difficulty"] = 1, ["firstKillAt"] = "2026-11-05T10:00:00Z", ["lastKillAt"] = "2026-11-05T10:00:00Z", ["killCount"] = 1 },
},
},
}
`;

test("the upload reader returns the same file with and without a to-do list", () => {
  expect(parseEverlootLua(file(TODO), true)).toEqual(parseEverlootLua(file(""), true));
});

test("neither the upload nor the private sync sends any of the list", async () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-todo-"));
  const path = join(dir, "Everloot.lua");
  writeFileSync(path, file(TODO));
  const bodies: string[] = [];
  const send = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    bodies.push(String(init?.body));
    const body = JSON.parse(String(init?.body));
    return String(url).endsWith("/api/intake")
      ? Response.json({ ok: true, persisted: true, uploadId: "u-1", accepted: body.records.map((r: { kind: string }, index: number) => ({ index, kind: r.kind })), rejected: [] })
      : Response.json({ characters: [{ index: 0, result: "synced", categories: { boss_kills: "stored" } }], skipped: 0 });
  }) as unknown as typeof fetch;
  const endpoint = "https://everloot.example";
  await uploadFile(path, { endpoint, fetch: send, state: createSentState(join(dir, "upload.json")) });
  await sendSync(path, { endpoint, key: `evl_${"ab".repeat(32)}`, fetch: send, state: createSentState(join(dir, "sync.json")) });
  // Both really sent something, so an empty request cannot pass for a clean one.
  expect(bodies.some((b) => b.includes('"loot"'))).toBe(true);
  expect(bodies.some((b) => b.includes('"boss_kill_owned"'))).toBe(true);
  expect(bodies.join("\n")).not.toMatch(/MARK|todo/);
});
