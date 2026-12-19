import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import Link from "@/components/Link";
import AuthShell, { AUTH_BUTTON } from "@/components/AuthShell";
import {
  ASSISTANT_CONSENT, ASSISTANT_ISSUER, CHARACTER_SCOPE, COMBAT_SCOPE, INVENTORY_SCOPE, approvableScopes, assistantCharacters,
  assistantName, assistantOAuthOn, registeredClient, type AssistantScope,
} from "@/lib/assistant-oauth";
import { consentCookieName, readConsentCookie, type ConsentProblem } from "@/lib/assistant-oauth-routes";
import { signInPath } from "@/lib/auth/return-to";
import { getUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
// A native same-origin POST needs a real Origin header. The OAuth callback response separately suppresses its referrer.
export const metadata: Metadata = { title: "Connect an assistant", robots: { index: false, follow: false }, referrer: "same-origin" };

const PARTS: Record<AssistantScope, { field: string; label: string; note: string } | undefined> = {
  [CHARACTER_SCOPE]: {
    field: "character", label: "Character sheet",
    note: "Gear, talents, professions, stats, saved gold, quests, attunements, reputations, achievements, mounts, lockouts and boss kills, each with its capture date.",
  },
  [INVENTORY_SCOPE]: {
    field: "inventory", label: "Bags and bank",
    note: "Saved bag and bank contents and item counts. Needs bag and bank sync turned on for the character.",
  },
  [COMBAT_SCOPE]: {
    field: "combat", label: "Combat and PvP history",
    note: "Your recent saved boss, arena and world PvP entries. Other players’ names are not included.",
  },
  "read:stock": undefined,
};

const PROBLEMS: Record<ConsentProblem, string> = {
  nothing: "Choose at least one thing to share.",
  character: "Choose one of your linked characters.",
  inventory: "Bag and bank sync is off for that character. Turn it on in Characters & sync, or leave Bags and bank unticked.",
};

const alertBox = "rounded-card border border-danger bg-panel px-4 py-3";

export default async function AuthorizeAssistant({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!assistantOAuthOn()) notFound();
  const { flow, problem } = await searchParams;
  if (typeof flow !== "string") notFound();
  const nameOfCookie = consentCookieName(flow);
  if (!nameOfCookie) notFound();
  const params = readConsentCookie((await cookies()).get(nameOfCookie)?.value);
  if (!params) notFound();
  const client = await registeredClient(params.client_id);
  const name = client && assistantName(client.redirect_uri);
  if (!name) notFound();
  const user = await getUser();
  if (!user) redirect(signInPath(`${ASSISTANT_CONSENT}?flow=${flow}`));
  const characters = await assistantCharacters(user.id);
  const anyInventory = characters.some(({ inventory }) => inventory);
  const message = typeof problem === "string" && Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem as ConsentProblem] : null;

  return (
    <AuthShell art={null} title={`Connect ${name}`} lede={<p className="text-sm text-fg-2">Signed in as {user.name}</p>}>
      {message && <div className={alertBox}><p role="alert" className="text-sm text-fg">{message}</p></div>}
      <p className="text-sm text-fg-2">
        {name} can search Everloot’s game database. Choose one character and what {name} may also read about it. Access
        lasts up to 30 days, and you can disconnect it any time in Everloot settings.
      </p>
      <form method="post" action={`${ASSISTANT_ISSUER}/consent`} className="space-y-4">
        <input type="hidden" name="flow" value={flow} />
        <input type="hidden" name="account" value={user.id} />
        {characters.length > 0 ? (
          <>
            <label className="block space-y-2 text-sm font-semibold text-fg">
              Character
              <select name="link" required defaultValue={characters.length === 1 ? characters[0].id : ""}
                className="min-h-11 w-full rounded-control border border-edge bg-canvas px-3 text-base text-fg">
                {characters.length > 1 && <option value="" disabled>Choose a character</option>}
                {characters.map(({ id, name: character, realm, inventory }) => (
                  <option key={id} value={id}>{character} · {realm}{inventory ? "" : " · bag and bank sync off"}</option>
                ))}
              </select>
            </label>
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-fg">What {name} can read</legend>
              {approvableScopes().map((scope) => {
                const part = PARTS[scope];
                if (!part) return null;
                const unavailable = scope === INVENTORY_SCOPE && !anyInventory;
                return (
                  <label key={scope} className="flex items-start gap-3 text-sm">
                    <input type="checkbox" name={part.field} value="1" className="mt-0.5 size-5 shrink-0"
                      defaultChecked={!unavailable && params.scopes.includes(scope)} disabled={unavailable} />
                    <span>
                      <span className="text-fg">{part.label}</span>
                      <span className="block text-muted">
                        {unavailable
                          ? <>Turn on bag and bank sync for a character in <Link href="/settings#characters" className="underline">Characters &amp; sync</Link> first.</>
                          : part.note}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <button className={`${AUTH_BUTTON} btn-primary`} type="submit" name="decision" value="allow">Allow</button>
          </>
        ) : (
          <p className="text-sm text-fg-2">Link a character in{" "}
            <Link href="/settings#characters" className="underline">Characters &amp; sync</Link>, then retry in {name}.</p>
        )}
        <button className={AUTH_BUTTON} type="submit" name="decision" value="deny" formNoValidate>Cancel</button>
      </form>
    </AuthShell>
  );
}
