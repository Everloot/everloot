import { afterEach, expect, test, vi } from "vitest";
import { dynamic, GET } from "./route";

const VARS = ["EVERLOOT_FREE_CHAT_KEY", "EVERLOOT_FREE_CHAT_BASE_URL", "EVERLOOT_FREE_CHAT_MODEL", "EVERLOOT_FREE_CHAT_CF_ACCOUNT_ID", "EVERLOOT_FREE_CHAT_CF_TOKEN", "EVERLOOT_FREE_CHAT_CF_FREE_PLAN"];
const off = () => { for (const name of VARS) vi.stubEnv(name, ""); };
afterEach(() => vi.unstubAllEnvs());

test("reads the settings on every request, so a provider switched on shows without a new build", async () => {
  off();
  expect(dynamic).toBe("force-dynamic");
  const res = GET();
  expect(await res.json()).toEqual({ names: [] });
  expect(res.headers.get("cache-control")).toBe("no-store");
  vi.stubEnv("EVERLOOT_FREE_CHAT_KEY", "gsk_dummydummydummy");
  expect(await GET().json()).toEqual({ names: ["Groq"] });
});

test("answers with names only: no key, token, account or model", async () => {
  off();
  const secret = { EVERLOOT_FREE_CHAT_KEY: "gsk_dummydummydummy", EVERLOOT_FREE_CHAT_CF_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", EVERLOOT_FREE_CHAT_CF_TOKEN: "cf-dummy-token" };
  for (const [name, value] of Object.entries(secret)) vi.stubEnv(name, value);
  vi.stubEnv("EVERLOOT_FREE_CHAT_CF_FREE_PLAN", "1");
  const res = GET();
  const seen = JSON.stringify([...res.headers]) + await res.text();
  expect(seen).toContain('{"names":["Groq","Cloudflare"]}');
  for (const value of [...Object.values(secret), "gpt-oss"]) expect(seen).not.toContain(value);
});
