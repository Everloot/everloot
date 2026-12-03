import { NextResponse } from "next/server";
import { fail, NO_STORE, profileAccount } from "@/lib/account-shell";
import { githubLogin } from "@/lib/open-source-github";
import { linkedGitHub, openSourceOn } from "@/lib/open-source-store";
import { authQuery, siteUrl } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(result: "saved" | "hidden" | "invalid" | "unavailable") {
  return NextResponse.redirect(new URL(`/settings?openSource=${result}#open-source`, siteUrl()), { status: 303, headers: NO_STORE });
}

export async function POST(req: Request) {
  if (!openSourceOn()) return fail(404, "Not found");
  let form: FormData;
  let user;
  try {
    user = await profileAccount(req, true);
    if (user instanceof Response) return user;
    form = await req.formData();
  } catch {
    return back("unavailable");
  }
  if (form.get("owner") !== user.id) return fail(409, "Your signed-in account changed. Reload Settings and try again.");

  const action = form.get("action");
  if (action !== "show" && action !== "hide") return back("invalid");
  const accountId = form.get("account");
  const characterId = form.get("character");
  if (action === "show" && (
    typeof accountId !== "string" || !uuid.test(accountId) ||
    (characterId !== null && characterId !== "" && (typeof characterId !== "string" || !uuid.test(characterId)))
  )) return back("invalid");

  try {
    const account = action === "show" ? (await linkedGitHub(user.id)).find((row) => row.id === accountId) : null;
    if (action === "show" && !account) return back("invalid");
    const login = account ? await githubLogin(account.account_id) : null;
    const saved = await authQuery<boolean>("rpc/save_open_source_credit", {
      method: "POST",
      body: JSON.stringify({
        p_user_id: user.id, p_auth_account_id: account?.id ?? null, p_github_login: login,
        p_character_id: account && characterId ? characterId : null,
      }),
    });
    return back(saved ? action === "hide" ? "hidden" : "saved" : "invalid");
  } catch {
    return back("unavailable");
  }
}
