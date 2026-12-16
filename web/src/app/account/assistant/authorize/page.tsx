import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import Link from "@/components/Link";
import AuthShell, { AUTH_BUTTON } from "@/components/AuthShell";
import {
  ASSISTANT_CONSENT, ASSISTANT_ISSUER, assistantName, assistantOAuthOn, registeredClient, stockCharacters,
} from "@/lib/assistant-oauth";
import { consentCookieName, readConsentCookie } from "@/lib/assistant-oauth-routes";
import { signInPath } from "@/lib/auth/return-to";
import { getUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
// A native same-origin POST needs a real Origin header. The OAuth callback response separately suppresses its referrer.
export const metadata: Metadata = { title: "Connect an assistant", robots: { index: false, follow: false }, referrer: "same-origin" };

export default async function AuthorizeAssistant({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!assistantOAuthOn()) notFound();
  const { flow } = await searchParams;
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
  const characters = await stockCharacters(user.id);

  return (
    <AuthShell art={null} title={`Connect ${name}`} lede={<p className="text-sm text-fg-2">Signed in as {user.name}</p>}>
      <p className="text-sm text-fg-2">
        Allow {name} to read dated bag and bank counts for one item at a time from one character. Access lasts up to
        30 days. You can disconnect it in Everloot settings.
      </p>
      <form method="post" action={`${ASSISTANT_ISSUER}/consent`} className="space-y-4">
        <input type="hidden" name="flow" value={flow} />
        <input type="hidden" name="account" value={user.id} />
        {characters.length > 0 ? (
          <>
            <label className="block space-y-2 text-sm font-semibold text-fg">
              Character
              <select name="link" required defaultValue="" className="min-h-11 w-full rounded-control border border-edge bg-canvas px-3 text-base text-fg">
                <option value="" disabled>Choose a character</option>
                {characters.map(({ id, name, realm }) => <option key={id} value={id}>{name} · {realm}</option>)}
              </select>
            </label>
            <button className={`${AUTH_BUTTON} btn-primary`} type="submit" name="decision" value="allow">Allow item counts</button>
          </>
        ) : (
          <p className="text-sm text-fg-2">Enable private bag and bank sync for a linked character in{" "}
            <Link href="/settings#characters" className="underline">Characters &amp; sync</Link>, then retry in {name}.</p>
        )}
        <button className={AUTH_BUTTON} type="submit" name="decision" value="deny" formNoValidate>Cancel</button>
      </form>
    </AuthShell>
  );
}
