import { hashKey, presentedKey } from "./api-keys";
import { fail } from "./character-links-store";
import { intakeQuota } from "./intake-quota";
import { syncAccount } from "./private-sync-store";

export async function combatHistorySyncAccount(req: Request): Promise<string | Response> {
  const account = await syncAccount(req);
  if (account instanceof Response) return account;
  const quota = await intakeQuota.syncKey(hashKey(`combat-history|${presentedKey(req)!}`));
  if (!quota.allowed) return fail(429, "Try again later.", { "Retry-After": String(quota.retryAfter) });
  return account;
}

export async function readCombatHistoryJson(req: Request, maxBytes: number): Promise<unknown> {
  const tooLarge = () => fail(413, "Combat history request is too large.");
  if (Number(req.headers.get("content-length")) > maxBytes) return tooLarge();
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return tooLarge();
    }
    chunks.push(part.value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; } catch { return fail(400, "Send JSON."); }
}
