import { expect, test, vi } from "vitest";
import { POST } from "./route";

const player = "00000000-0000-4000-8000-00000000a001";
const account = "00000000-0000-4000-8000-00000000b001";
const store = vi.hoisted(() => ({ save: vi.fn(async () => true), login: vi.fn(async () => "verified-player") }));

vi.mock("@/lib/account-shell", () => ({
  NO_STORE: { "Cache-Control": "private, no-store" },
  profileAccount: async () => ({ id: player }),
  fail: (status: number, error: string) => Response.json({ error }, { status }),
}));
vi.mock("@/lib/open-source-store", () => ({
  openSourceOn: () => true,
  linkedGitHub: async () => [{ id: account, account_id: "317951" }],
}));
vi.mock("@/lib/open-source-github", () => ({ githubLogin: store.login }));
vi.mock("@/lib/supabase/server", () => ({ authQuery: store.save, siteUrl: () => "https://everloot.app" }));

const submit = (fields: Record<string, string>) => POST(new Request("https://everloot.app/api/me/open-source", {
  method: "POST", body: new URLSearchParams(fields), headers: { origin: "https://everloot.app" },
}));

test("a stale settings form cannot publish under a switched account", async () => {
  store.save.mockClear();
  const res = await submit({ owner: "different-owner", action: "show", account });
  expect(res.status).toBe(409);
  expect(store.save).not.toHaveBeenCalled();
});

test("publication verifies the linked ID and hiding skips GitHub", async () => {
  store.login.mockClear();
  const shown = await submit({ owner: player, action: "show", account, character: "" });
  expect(shown.headers.get("location")).toContain("openSource=saved#open-source");
  expect(store.login).toHaveBeenCalledWith("317951");
  expect(store.save).toHaveBeenLastCalledWith("rpc/save_open_source_credit", expect.objectContaining({
    body: JSON.stringify({ p_user_id: player, p_auth_account_id: account, p_github_login: "verified-player", p_character_id: null }),
  }));
  store.login.mockClear();
  const hidden = await submit({ owner: player, action: "hide", account });
  expect(hidden.headers.get("location")).toContain("openSource=hidden#open-source");
  expect(store.login).not.toHaveBeenCalled();
});
