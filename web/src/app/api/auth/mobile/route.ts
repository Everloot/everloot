import { createHash, createHmac, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { authV2Enabled, withAuth } from "@/lib/auth/auth";
import { admit } from "@/lib/data-guard";
import { siteUrl } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const PATH = "/api/auth/mobile";
const STATE_COOKIE = "__Host-everloot_mobile_oauth";
const HEADERS = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
const CODE = /^[A-Za-z0-9_-]{43}$/;
const cookie = { path: "/", httpOnly: true, sameSite: "lax", secure: true } as const;
const fault = (status: number, error: string) => Response.json({ error }, { status, headers: HEADERS });
const nonce = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
const identifier = (code: string, challenge: string) => `ios-oauth:${digest(code)}:${challenge}`;

function appCallback(value: Record<string, string>) {
  const url = new URL("app.everloot.ios.auth://complete");
  url.search = new URLSearchParams(value).toString();
  return NextResponse.redirect(url, { headers: HEADERS });
}

/** Uses the established Battle.net sign-in in the system authentication session. Only an opaque code returns to iOS. */
export async function GET(request: Request) {
  if (!authV2Enabled()) return fault(404, "Battle.net sign-in is unavailable.");
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const challenge = url.searchParams.get("challenge");

  if (state === null && challenge && CODE.test(challenge)) {
    const admission = await admit(request, "mcp");
    if (admission instanceof Response) return admission;
    const state = nonce();
    const signIn = new URL("/api/auth/bnet", siteUrl());
    signIn.searchParams.set("returnTo", `${PATH}?state=${state}`);
    const response = NextResponse.redirect(signIn, { headers: HEADERS });
    response.cookies.set(STATE_COOKIE, `${state}.${challenge}`, { ...cookie, maxAge: 600 });
    return response;
  }

  const browserState = request.headers.get("cookie")?.split(/;\s*/).find((part) => part.startsWith(`${STATE_COOKIE}=`))
    ?.slice(STATE_COOKIE.length + 1).split(".");
  if (!state || !CODE.test(state) || challenge !== null || browserState?.length !== 2 || browserState[0] !== state ||
      !CODE.test(browserState[1]!)) return fault(400, "Start sign-in again in Everloot.");

  try {
    const result = await withAuth(async (auth) => {
      const session = await auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } });
      if (!session) return appCallback({ error: "cancelled" });
      const code = nonce();
      const { internalAdapter } = await auth.$context;
      const created = await internalAdapter.createVerificationValue({
        identifier: identifier(code, browserState[1]!), value: session.user.id, expiresAt: new Date(Date.now() + 90_000),
      });
      return created ? appCallback({ code }) : appCallback({ error: "unavailable" });
    });
    result.cookies.set(STATE_COOKIE, "", { ...cookie, maxAge: 0 });
    return result;
  } catch {
    return appCallback({ error: "unavailable" });
  }
}

/** Atomically consumes the short-lived code bound to the native app's S256 verifier and creates a new app session. */
export async function POST(request: Request) {
  if (!authV2Enabled()) return fault(404, "Battle.net sign-in is unavailable.");
  if (request.headers.get("origin") !== siteUrl()) return fault(403, "Invalid origin.");
  const admission = await admit(request, "mcp");
  if (admission instanceof Response) return admission;
  const reader = request.body?.getReader();
  if (!reader) return fault(400, "Missing sign-in exchange.");
  const bytes = new Uint8Array(512);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) {
        await reader.cancel();
        return fault(413, "Sign-in exchange is too large.");
      }
      bytes.set(value, size);
      size += value.length;
    }
  } catch {
    return fault(400, "Invalid sign-in exchange.");
  } finally {
    reader.releaseLock();
  }
  let body: { code?: unknown; verifier?: unknown } | null = null;
  try { body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))); } catch {}
  const { code, verifier } = body ?? {};
  if (typeof code !== "string" || typeof verifier !== "string" || !CODE.test(code) || !CODE.test(verifier)) {
    return fault(400, "Invalid sign-in exchange.");
  }

  try {
    return await withAuth(async (auth) => {
      const { internalAdapter, authCookies, secret } = await auth.$context;
      const proof = await internalAdapter.consumeVerificationValue(identifier(code, digest(verifier)));
      if (!proof) return fault(401, "This sign-in has expired. Start again in Everloot.");
      const session = await internalAdapter.createSession(proof.value, true);
      const response = NextResponse.json({ ok: true }, { headers: HEADERS });
      const { name, attributes } = authCookies.sessionToken;
      const signature = createHmac("sha256", secret).update(session.token).digest("base64");
      response.cookies.set(name, `${session.token}.${signature}`, {
        httpOnly: true, secure: true, sameSite: "lax", path: attributes.path ?? "/",
      });
      return response;
    });
  } catch {
    return fault(503, "Battle.net sign-in is temporarily unavailable.");
  }
}
