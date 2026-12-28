import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { createUploadStore } from "../src/lib/upload-store";
import { auctionUpload, retainedMarket } from "./bench-market-fixture.mjs";

// market.json as the copying fold wrote it before #2085. The in-place fold must write the same bytes: 130 uploads are
// three fold batches, over a rollup with open scans, closed history and days that leave the window.
const NOW = Date.parse("2026-10-20T12:00:00Z");
const MIB = 1024 * 1024;
const UPLOADS = 130;
const cloud = { r2AccountId: "acct", r2AccessKeyId: "key", r2SecretAccessKey: "secret", r2Bucket: "bucket", supabaseUrl: "https://sb.example", supabaseServiceKey: "svc" };

async function rollup({ houses, marketMaxBytes }) {
  const retained = retainedMarket({ now: NOW, bytes: 2 * MIB, houses, openEntries: 6_000, lastReceivedAt: new Date(NOW - 3_600_000).toISOString(), lastIds: ["before"] });
  const rows = Array.from({ length: UPLOADS }, (_, n) => ({ id: `u${n}`, object_key: `uploads/${n}.json`, received_at: new Date(NOW - (UPLOADS - n) * 1000).toISOString() }));
  let body = null;
  const fetch = async (input, init) => {
    const request = new Request(input, init);
    const { hostname, pathname } = new URL(request.url);
    if (hostname === "sb.example") return Response.json(rows);
    const upload = /uploads\/(\d+)\.json$/.exec(pathname);
    if (upload) return Response.json(auctionUpload(Number(upload[1]), { now: NOW, houses, itemsPerPart: 10 }), { headers: { etag: '"upload"' } });
    if (request.method === "PUT") { body = await request.text(); return new Response(null); }
    return new Response(retained.body, { headers: { etag: '"retained"' } });
  };
  const result = await createUploadStore({ cloud, localDir: "unused", fetch, now: () => new Date(NOW), marketMaxBytes }).writeMarket();
  return { result, body, sha256: createHash("sha256").update(body).digest("hex") };
}

test.each([
  { houses: 3, marketMaxBytes: 10 * MIB, sha256: "e7db36bdb6a5c149838ba7a75ec3369420b467a7a8f8fd4d1d9a7d93257ef241" },
  { houses: 15, marketMaxBytes: 10 * MIB, sha256: "5a193142fdd1893c19f680e76d10747644c7c38d709adde32fa52eaeab2adf8b" },
  { houses: 3, marketMaxBytes: 2 * MIB, sha256: "b324675337bec8efca163fde78fd3e6064ad34f9dfa06dcd669e49723fcf3a65" },
  { houses: 15, marketMaxBytes: 2 * MIB, sha256: "01034617bd87fddaa74823f33b27d1e400b67e783d777d512d08ff28551c7347" },
])("the rollup's bytes are unchanged: $houses houses, limit $marketMaxBytes", async ({ houses, marketMaxBytes, sha256 }) => {
  const out = await rollup({ houses, marketMaxBytes });
  expect(out.result.added).toBe(UPLOADS);
  expect(Buffer.byteLength(out.body)).toBeLessThanOrEqual(marketMaxBytes);
  expect(out.result.trimmedDays > 0).toBe(marketMaxBytes < 10 * MIB);
  expect(out.sha256).toBe(sha256);
});
