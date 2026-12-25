import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "@/components/Link";
import { Card } from "@/components/ui";
import {
  ASSISTANT_ISSUER, ASSISTANT_SETTINGS, assistantCharacters, assistantName, assistantOAuthOn, grantedParts, listAssistants,
  oauthResource,
} from "@/lib/assistant-oauth";
import { signInPath } from "@/lib/auth/return-to";
import { getUser } from "@/lib/supabase/server";
import { utcDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assistant connections", robots: { index: false, follow: false }, referrer: "same-origin" };

export default async function AssistantConnections() {
  if (!assistantOAuthOn()) notFound();
  const user = await getUser();
  if (!user) redirect(signInPath(ASSISTANT_SETTINGS));
  const [grants, characters] = await Promise.all([listAssistants(user.id), assistantCharacters(user.id)]);
  const names = new Map(characters.map(({ id, name, realm }) => [id, `${name} · ${realm}`]));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/settings#integrations" className="text-sm underline">Back to Integrations</Link>
      <h1 className="text-title text-fg">Assistant connections</h1>
      <Card>
        <p className="text-sm text-fg-2">Add this address as an OAuth connector in ChatGPT or Claude. It answers game questions from
          Everloot’s database and, for the character you approve, the parts you choose.</p>
        <code className="block break-all py-2 text-sm">{oauthResource()}</code>
        <Link href="/docs/mcp/clients#character-sign-in" className="text-sm underline">Connection steps</Link>
      </Card>
      <h2 className="text-base font-semibold">Connected assistants</h2>
      {grants.length === 0 ? <p className="text-sm text-fg-2">No active private connections.</p> : (
        <ul className="space-y-2">
          {grants.map((grant) => {
            const assistant = assistantName(grant.assistant_oauth_clients.redirect_uri);
            return (
              <li key={grant.id}>
                <Card className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">{assistant ?? "Assistant"} · {names.get(grant.link_id) ?? "Character unavailable"}</p>
                    <p className="text-sm text-fg-2">{grantedParts(grant.scopes)} · expires <time dateTime={grant.expires_at}>{utcDay(grant.expires_at)} UTC</time></p>
                  </div>
                  <form method="post" action={`${ASSISTANT_ISSUER}/disconnect`}>
                    <input type="hidden" name="grant" value={grant.id} />
                    <button className="btn" type="submit" aria-label={`Disconnect ${assistant ?? "assistant"}`}>Disconnect</button>
                  </form>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
