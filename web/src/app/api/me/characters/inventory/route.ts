import { NextResponse } from "next/server";
import { hashKey, presentedKey } from "@/lib/api-keys";
import { characterSecret } from "@/lib/census-intake";
import { fail, NO_STORE } from "@/lib/character-links-store";
import { exchangeCharacterInventory, inventoryOn, inventoryRequest } from "@/lib/character-inventory-store";
import { intakeQuota } from "@/lib/intake-quota";
import { syncAccount, unavailable } from "@/lib/private-sync-store";

export const dynamic = "force-dynamic";
const MAX_BYTES = 128_000;
const MAX_CLOCK_SKEW = 5 * 60_000;

async function readBody(req: Request): Promise<unknown> {
  const tooLarge = () => fail(413, "Inventory snapshot is too large.");
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return tooLarge();
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader?.read();
    if (!part || part.done) break;
    size += part.value.byteLength;
    if (size > MAX_BYTES) {
      await reader!.cancel();
      return tooLarge();
    }
    chunks.push(part.value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; } catch { return fail(400, "Send JSON."); }
}

export async function POST(req: Request) {
  try {
    if (!inventoryOn()) return fail(404, "Not found");
    const account = await syncAccount(req);
    if (account instanceof Response) return account;
    const quota = await intakeQuota.syncKey(hashKey(`inventory|${presentedKey(req)!}`));
    if (!quota.allowed) return fail(429, "Try again later.", { "Retry-After": String(quota.retryAfter) });
    const body = await readBody(req);
    if (body instanceof Response) return body;
    const parsed = inventoryRequest.safeParse(body);
    if (!parsed.success) return fail(400, "Send one linked character and, for a capture, its current inventory grant and bag or bank counts.");
    const request = parsed.data;
    const cutoff = Date.now() + MAX_CLOCK_SKEW;
    if ("locations" in request && request.locations.some(({ capturedAt }) => Date.parse(capturedAt) > cutoff)) {
      return fail(400, "An inventory capture cannot be in the future.");
    }
    const secret = characterSecret();
    if (!secret) return unavailable();
    const result = await exchangeCharacterInventory(account, request, secret);
    if ("locations" in request && !result.outcomes) return fail(409, "Inventory sync needs a current grant for this linked character.");
    return NextResponse.json(result, { headers: NO_STORE });
  } catch {
    return unavailable();
  }
}
