import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { RateLimitStore, UsageCounter } from "../auth/db";
import { ipv6Subscriber } from "../intake-quota";
import { edgeClientIp, onTrustedEdge } from "../platform";
import { FREE_BUDGET, FREE_TOOLS, SYSTEM } from "./agent";
import { CATALOGUE } from "./catalogue";

/**
 * Everloot (free): an OpenAI-compatible POST /chat/completions on this site, in front of a provider's free tier, for
 * /chat visitors with no key of their own. The key lives here, on the server, and never reaches the page. The proxy
 * picks the model, puts Everloot's own system prompt first, offers only the free tools, caps what is written, and
 * sends the provider nothing of the visitor's but the conversation: no cookie, no key, no address.
 *
 * Providers are tried in order, each on only when its env is set:
 * 1. EVERLOOT_FREE_CHAT_KEY, with optional EVERLOOT_FREE_CHAT_BASE_URL (https only) and EVERLOOT_FREE_CHAT_MODEL:
 *    Groq's free plan with openai/gpt-oss-120b by default. Groq's caps hold for any address set there, and one of
 *    Cloudflare's turns it off: Workers AI goes only through 2, with its own check and cap.
 * 2. EVERLOOT_FREE_CHAT_CF_ACCOUNT_ID, EVERLOOT_FREE_CHAT_CF_TOKEN and EVERLOOT_FREE_CHAT_CF_FREE_PLAN=1: Cloudflare
 *    Workers AI's free daily Neurons, with @cf/openai/gpt-oss-20b. The last one is the owner's word that the account
 *    is on Workers Free, where Cloudflare itself refuses a call past the day's free Neurons (HTTP 429, code 3036).
 *    Workers Paid bills it instead, whatever used the free ones up, and has no spending limit for Workers AI: this
 *    file counts only its own calls, so without that word the provider stays off. It is asked only when the one before it is at a cap below, or answered 429, 413,
 *    a 5xx or nothing in time, before any of the answer reached the page; once the answer streams, it is that provider's.
 */

export const FREE_DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
export const FREE_DEFAULT_MODEL = "openai/gpt-oss-120b";
/** Cloudflare's own addresses (Workers AI, AI Gateway): refused as provider 1, which has neither the plan check nor the Neuron cap. */
const CLOUDFLARE_HOST = /(^|\.)cloudflare\.com\.?$/i;
const CLOUDFLARE_MODEL = "@cf/openai/gpt-oss-20b";

/**
 * Completion calls, not answers: one answer is one call plus one per tool round (FREE_BUDGET.rounds), so usually 2
 * or 3. A visitor gets 6 a minute and 18 a day (6 to 9 answers), whichever provider answers: five visitors at their
 * limit use Groq's day of 90 calls, where one of 45 would have let two do it.
 *
 * Each provider also has its own caps for the whole site, a tenth under its free tier for a day, counted from
 * 00:00 UTC, when Cloudflare's free day starts:
 *
 * - Groq's free plan allows openai/gpt-oss-120b 10 requests and 8,000 tokens a minute, 100 requests and 200,000
 *   tokens a day (console.groq.com/docs/rate-limits). The caps are 90 calls and 180,000 tokens a day, and the
 *   published numbers for the minute. A call reserves its estimated tokens before it is sent; what it really used
 *   replaces that when the answer ends. A call that does not fit in what is left of the minute goes to the next
 *   provider. The minutes here are the clock's, so two busy ones side by side can pass Groq's own sliding limit;
 *   its 429 then hands the call on too, and Groq is left alone for the rest of that minute.
 * - Cloudflare gives 10,000 free Neurons a day (developers.cloudflare.com/workers-ai/platform/pricing). The cap is
 *   9,000. A call reserves the most it can cost: one token for every byte of its request, `templateTokens` for what
 *   the model's chat template adds, and all it may write. What it really used replaces that when the answer ends and
 *   says so; otherwise the reservation stays. A request over `cloudflareBytes` skips Cloudflare.
 *
 * Past every provider, the page shows Everloot search.
 */
export const FREE_CHAT_LIMITS = {
  perMinute: 6, perDay: 18,
  groq: { callsPerDay: 90, tokensPerDay: 180_000, callsPerMinute: 10, tokensPerMinute: 8_000 },
  cloudflare: { neuronsPerDay: 9_000 },
  cloudflareBytes: 20_000,
  templateTokens: 500,
} as const;

const DAY = 86_400;
const MAX_BODY = 96_000;
const MAX_MESSAGES = 40;
const MAX_CONTENT = 12_000;
const MAX_TOOL_CHARS = 4_000;
/** How long a provider has to start answering before the next one is asked. */
const HEADERS_TIMEOUT_MS = 15_000;

/** What the whole site may ask of a provider. A day is a UTC date; a minute is the clock's. */
export interface SiteLimits { callsPerDay?: number; neuronsPerDay?: number; tokensPerDay?: number; callsPerMinute?: number; tokensPerMinute?: number }

export interface FreeProvider {
  /** Names its caps' keys. */
  id: string;
  /** Shown on /chat and on each answer it writes. */
  name: string;
  key: string;
  baseUrl: string;
  model: string;
  limits: SiteLimits;
  /** What a million tokens cost, where the free tier is counted in Neurons. */
  neurons?: { input: number; output: number };
  /** reasoning_effort to send, only where the provider documents it for the model; null sends none. */
  reasoning: "low" | null;
  /** The largest request it is sent, in bytes; a longer one skips it. */
  maxBytes?: number;
}

/** The free providers that are on, in the order they are tried. */
export function freeChatProviders(env: Record<string, string | undefined> = process.env): FreeProvider[] {
  const out: FreeProvider[] = [];
  const key = env.EVERLOOT_FREE_CHAT_KEY?.trim();
  if (key) {
    const baseUrl = (env.EVERLOOT_FREE_CHAT_BASE_URL?.trim() || FREE_DEFAULT_BASE_URL).replace(/\/+$/, "");
    let url: URL | null = null;
    try { url = new URL(baseUrl); } catch { /* off */ }
    if (url?.protocol === "https:" && !CLOUDFLARE_HOST.test(url.hostname)) {
      const model = env.EVERLOOT_FREE_CHAT_MODEL?.trim() || FREE_DEFAULT_MODEL;
      const name = CATALOGUE.find((p) => p.baseUrl === baseUrl)?.name ?? url.host;
      // Groq documents reasoning_effort low/medium/high for its gpt-oss models (console.groq.com/docs/reasoning).
      const reasoning = baseUrl === FREE_DEFAULT_BASE_URL && model.startsWith("openai/gpt-oss-") ? "low" : null;
      out.push({ id: name.toLowerCase(), name, key, baseUrl, model, limits: FREE_CHAT_LIMITS.groq, reasoning });
    }
  }
  const account = env.EVERLOOT_FREE_CHAT_CF_ACCOUNT_ID?.trim() ?? "";
  const token = env.EVERLOOT_FREE_CHAT_CF_TOKEN?.trim();
  if (/^[0-9a-f]{32}$/i.test(account) && token && env.EVERLOOT_FREE_CHAT_CF_FREE_PLAN?.trim() === "1") {
    out.push({
      id: "cloudflare", name: "Cloudflare", key: token, baseUrl: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1`,
      // Cloudflare lists reasoning levels for gpt-oss-20b but documents no parameter for them on this endpoint: none is sent.
      model: CLOUDFLARE_MODEL, limits: FREE_CHAT_LIMITS.cloudflare, neurons: { input: 18_182, output: 27_273 }, reasoning: null, maxBytes: FREE_CHAT_LIMITS.cloudflareBytes,
    });
  }
  return out;
}

/** What the /chat page is told: the names of the providers that are on, in order. Never a key. */
export function freeChatNames(env: Record<string, string | undefined> = process.env): string[] {
  return freeChatProviders(env).map((p) => p.name);
}

type Code = "free_chat_off" | "free_chat_bad_request" | "free_chat_limit" | "free_chat_unavailable" | "free_chat_upstream";

function refuse(status: number, code: Code, message: string, retryAfter?: number | string | null): Response {
  const headers: Record<string, string> = { "cache-control": "no-store" };
  if (retryAfter !== undefined && retryAfter !== null && /^\d+$/.test(String(retryAfter))) headers["retry-after"] = String(retryAfter);
  return Response.json({ error: { message, code } }, { status, headers });
}

interface Message { role: "user" | "assistant" | "tool"; content: string | null; tool_calls?: unknown[]; tool_call_id?: string }

const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

/** The page's messages with only the fields a chat turn has; null when any is malformed or too long. System turns are dropped. */
function readMessages(raw: unknown): Message[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) return null;
  const out: Message[] = [];
  for (const m of raw as Record<string, unknown>[]) {
    if (!m || typeof m !== "object") return null;
    if (m.role === "system") continue;
    if (m.role !== "user" && m.role !== "assistant" && m.role !== "tool") return null;
    if (m.content !== null && !text(m.content, MAX_CONTENT)) return null;
    const message: Message = { role: m.role, content: m.content as string | null };
    if (m.role === "tool") {
      if (!text(m.tool_call_id, 200)) return null;
      message.tool_call_id = m.tool_call_id;
    }
    if (m.role === "assistant" && m.tool_calls !== undefined) {
      if (!Array.isArray(m.tool_calls) || m.tool_calls.length > 8) return null;
      const calls = [];
      for (const c of m.tool_calls as { id?: unknown; function?: { name?: unknown; arguments?: unknown } }[]) {
        if (!text(c?.id, 200) || !text(c.function?.name, 64) || !text(c.function?.arguments, MAX_TOOL_CHARS)) return null;
        calls.push({ id: c.id, type: "function", function: { name: c.function!.name, arguments: c.function!.arguments } });
      }
      message.tool_calls = calls;
    }
    out.push(message);
  }
  return out.some((m) => m.role === "user") ? out : null;
}

/** The page's tools that are free tools, each small; null when one is oversized. Any other tool is left out. */
function readTools(raw: unknown): unknown[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const t of raw as { function?: { name?: unknown } }[]) {
    const name = t?.function?.name;
    if (typeof name !== "string" || !(FREE_TOOLS as readonly string[]).includes(name)) continue;
    if (JSON.stringify(t).length > MAX_TOOL_CHARS) return null;
    out.push(t);
  }
  return out;
}

/** The caller's address as the host's edge saw it (an IPv6 one by its /64), or "local" in development; null when it cannot be trusted. */
function clientAddress(req: Request, env: Record<string, string | undefined>): string | null {
  if (!onTrustedEdge(env)) return env.NODE_ENV === "production" ? null : "local";
  const ip = edgeClientIp(req, env) ?? "";
  if (!isIP(ip)) return null;
  return isIP(ip) === 6 ? ipv6Subscriber(ip) : ip;
}

interface Usage { input: number; output: number; total: number }
const NOTHING: Usage = { input: 0, output: 0, total: 0 };

const neurons = (p: FreeProvider, input: number, output: number) => (p.neurons ? Math.ceil((input * p.neurons.input + output * p.neurons.output) / 1e6) : 0);

interface Cost { calls: number; tokens: number; neurons: number }

/** What a call holds before it is sent. Tokens at three bytes each (English and JSON run at about four); Neurons, which can be billed, at one byte each. */
function reservation(p: FreeProvider, bytes: number, maxTokens: number): Cost {
  return { calls: 1, tokens: Math.ceil(bytes / 3) + maxTokens, neurons: neurons(p, bytes + FREE_CHAT_LIMITS.templateTokens, maxTokens) };
}

interface Budget { key: string; amount: number; max: number; unit: keyof Cost; resetMs: number }

const minuteOf = (ms: number) => Math.floor(ms / 60_000);

/** Every count one call adds to, each key naming its own minute or UTC date. */
function budgets(p: FreeProvider, cost: Cost, at: number): Budget[] {
  const minute = minuteOf(at);
  const date = new Date(at).toISOString().slice(0, 10);
  const minuteEnds = (minute + 1) * 60_000;
  const dayEnds = Date.parse(`${date}T00:00:00Z`) + DAY * 1000;
  const site = `free-chat:site:${p.id}`;
  // `daily:` keeps the row past the hour the store prunes the others after.
  const inMinute = (unit: keyof Cost, max?: number) => ({ key: `${site}:${unit}:${minute}`, amount: cost[unit], max, unit, resetMs: minuteEnds });
  const inDay = (unit: keyof Cost, max?: number) => ({ key: `daily:${site}:${unit}:${date}`, amount: cost[unit], max, unit, resetMs: dayEnds });
  const all = [
    inMinute("calls", p.limits.callsPerMinute), inMinute("tokens", p.limits.tokensPerMinute),
    inDay("calls", p.limits.callsPerDay), inDay("tokens", p.limits.tokensPerDay), inDay("neurons", p.limits.neuronsPerDay),
  ];
  return all.filter((b): b is Budget => b.max !== undefined);
}

const tokenCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/**
 * What a stream's data line says the call used, or null: `usage` on the last chunk, asked for with stream_options, or
 * Groq's own `x_groq.usage`. Without the split, both sides count the total, which can only be too much.
 */
function usedTokens(line: string): Usage | null {
  if (!line.startsWith("data:") || !line.includes('"total_tokens"')) return null;
  type Raw = { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown } | null | undefined;
  try {
    const chunk = JSON.parse(line.slice(5)) as { usage?: Raw; x_groq?: { usage?: Raw } | null };
    const usage = [chunk.usage, chunk.x_groq?.usage].find((u) => tokenCount(u?.total_tokens));
    if (!usage) return null;
    const total = usage.total_tokens as number;
    return { total, input: tokenCount(usage.prompt_tokens) ? usage.prompt_tokens : total, output: tokenCount(usage.completion_tokens) ? usage.completion_tokens : total };
  } catch { return null; }
}

/** Passes the stream through untouched. When it ends whole, `ended` hears what it used; a broken or stopped one keeps its reservation. */
function metered(body: ReadableStream<Uint8Array>, ended: (used: Usage | null) => Promise<void>): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  let rest = "";
  let used: Usage | null = null;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) used = usedTokens(line) ?? used;
    },
    flush: () => ended(usedTokens(rest) ?? used),
  }));
}

type Attempt = { answer: Response } | { next: "limit"; retryAfter: string | null } | { next: "failed" } | { stop: Response };

export function createFreeChat(deps: { env?: Record<string, string | undefined>; store: () => RateLimitStore & UsageCounter; send?: typeof fetch; timeoutMs?: number; now?: () => number }) {
  const env = deps.env ?? process.env;
  const send = deps.send ?? fetch;
  const timeoutMs = deps.timeoutMs ?? HEADERS_TIMEOUT_MS;
  const now = deps.now ?? Date.now;

  /** One provider, until its answer starts. A 429, a 413, a 5xx or no answer in time hands the call on; nothing has reached the page yet. */
  async function attempt(p: FreeProvider, body: string, req: Request): Promise<Attempt> {
    const timer = new AbortController();
    const clock = setTimeout(() => timer.abort(), timeoutMs);
    let upstream: Response;
    try {
      upstream = await send(`${p.baseUrl}/chat/completions`, {
        method: "POST",
        // Only these two headers, and only this provider's key: nothing of the visitor's request goes on.
        headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
        body,
        signal: AbortSignal.any([req.signal, timer.signal]),
        cache: "no-store",
      });
    } catch {
      return { next: "failed" };
    } finally {
      clearTimeout(clock);
    }
    // The provider's own words can name its account; the page gets ours.
    if (upstream.status === 429) return { next: "limit", retryAfter: upstream.headers.get("retry-after") };
    // 413: more tokens than this provider takes in one call. The next one may take it.
    if (upstream.status >= 500 || upstream.status === 413) return { next: "failed" };
    if (!upstream.ok || !upstream.body) return { stop: refuse(502, "free_chat_upstream", `The free model did not answer (HTTP ${upstream.status}).`) };
    return { answer: upstream };
  }

  /**
   * Counts a call against every site limit of its provider before it is sent, in one statement, so concurrent calls
   * cannot share the last place. Past any limit it is all given back, and `full` says in how many seconds to retry.
   * When the minute or the date turned while the store answered, the call would be sent in a period that did not
   * count it: that is given back too, and it is counted again.
   */
  async function reserve(store: UsageCounter, p: FreeProvider, cost: Cost): Promise<{ held: Budget[] } | { full: number }> {
    for (let tries = 0; tries < 3; tries++) {
      const at = now();
      const held = budgets(p, cost, at);
      const counts = await store.add(held.map(({ key, amount }) => ({ key, amount })));
      const over = held.filter((b, i) => counts[i] > b.max);
      const turned = minuteOf(now()) !== minuteOf(at);
      if (over.length === 0 && !turned) return { held };
      await store.add(held.map(({ key, amount }) => ({ key, amount: -amount })));
      if (!turned) return { full: Math.ceil((Math.max(...over.map((b) => b.resetMs)) - at) / 1000) };
    }
    return { full: 1 };
  }

  /** Puts what the call used in place of what it reserved. A failure leaves the reservation, which is the safe side. */
  async function settle(store: UsageCounter, p: FreeProvider, held: Budget[], used: Usage): Promise<void> {
    const real = { tokens: used.total, neurons: neurons(p, used.input, used.output) };
    const changes = held.flatMap((b) => (b.unit === "calls" || b.amount === real[b.unit] ? [] : [{ key: b.key, amount: real[b.unit] - b.amount }]));
    if (changes.length) await store.add(changes).catch(() => {});
  }

  async function POST(req: Request): Promise<Response> {
    const providers = freeChatProviders(env);
    if (providers.length === 0) return refuse(404, "free_chat_off", "The free model is off.");

    const raw = await req.text();
    if (raw.length > MAX_BODY) return refuse(413, "free_chat_bad_request", "The conversation is too long for the free model.");
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return refuse(400, "free_chat_bad_request", "The request is not JSON."); }
    const messages = body && typeof body === "object" ? readMessages(body.messages) : null;
    const tools = messages ? readTools(body.tools) : null;
    if (!messages || !tools) return refuse(400, "free_chat_bad_request", "The request is not a chat the free model takes.");
    const asked = typeof body.max_tokens === "number" && body.max_tokens > 0 ? Math.floor(body.max_tokens) : FREE_BUDGET.maxTokens;

    // The visitor's limits count once per completion call, whichever provider answers. The address is kept only as a keyed hash.
    const address = clientAddress(req, env);
    if (!address) return refuse(503, "free_chat_unavailable", "The free model is not available right now.");
    const visitor = createHmac("sha256", providers[0].key).update(`free-chat:${address}`).digest("hex").slice(0, 32);
    let store: RateLimitStore & UsageCounter;
    try {
      store = deps.store();
      for (const [key, window, max, message] of [
        [`free-chat:minute:${visitor}`, 60, FREE_CHAT_LIMITS.perMinute, "You have asked the free model a lot this minute. Try again shortly."],
        [`daily:free-chat:${visitor}`, DAY, FREE_CHAT_LIMITS.perDay, "You have used today's free answers."],
      ] as const) {
        const r = await store.consume(key, { window, max });
        if (!r.allowed) return refuse(429, "free_chat_limit", message, r.retryAfter);
      }
    } catch {
      return refuse(503, "free_chat_unavailable", "The free model is not available right now.");
    }

    let limited = false;
    let retryAfter: number | null = null;
    const atLimit = (seconds: number | null) => {
      limited = true;
      if (seconds !== null) retryAfter = Math.min(retryAfter ?? seconds, seconds);
    };
    const maxTokens = Math.min(asked, FREE_BUDGET.maxTokens);
    for (const p of providers) {
      const upstreamBody = JSON.stringify({
        model: p.model,
        messages: [{ role: "system", content: SYSTEM }, ...messages],
        ...(tools.length ? { tools } : {}),
        max_tokens: maxTokens,
        ...(p.reasoning ? { reasoning_effort: p.reasoning } : {}),
        stream: true,
        // The last chunk then says what the call used. Cloudflare documents no such option for its model: none is sent.
        ...(p.limits.tokensPerDay ? { stream_options: { include_usage: true } } : {}),
      });
      const bytes = new TextEncoder().encode(upstreamBody).length;
      const cost = reservation(p, bytes, maxTokens);
      if (p.maxBytes !== undefined && bytes > p.maxBytes) continue;
      if (p.limits.tokensPerMinute !== undefined && cost.tokens > p.limits.tokensPerMinute) continue;
      let held: Budget[];
      try {
        const r = await reserve(store, p, cost);
        if ("full" in r) { atLimit(r.full); continue; }
        held = r.held;
      } catch {
        continue; // Not counted, so not asked.
      }
      const r = await attempt(p, upstreamBody, req);
      if ("stop" in r) return r.stop;
      if ("answer" in r) {
        // The work after the stream starts from a promise made here, so it still has this request's context.
        let done!: (used: Usage | null) => void;
        const settled = new Promise<Usage | null>((resolve) => { done = resolve; }).then((used) => (used === null ? undefined : settle(store, p, held, used)));
        return new Response(metered(r.answer.body!, (used) => { done(used); return settled; }), {
          status: 200,
          headers: { "content-type": r.answer.headers.get("content-type") ?? "text/event-stream", "cache-control": "no-store", "x-everloot-provider": p.name },
        });
      }
      if (r.next === "limit") {
        atLimit(r.retryAfter !== null && /^\d+$/.test(r.retryAfter) ? Number(r.retryAfter) : null);
        // It used no tokens; and nobody else asks this provider again this minute.
        const block = held.find((b) => b.unit === "calls" && b.max === p.limits.callsPerMinute);
        await settle(store, p, held, NOTHING);
        if (block) await store.add([{ key: block.key, amount: block.max }]).catch(() => {});
      }
      if (req.signal.aborted) break;
    }
    return limited
      ? refuse(429, "free_chat_limit", "The free model has reached its limit for now.", retryAfter)
      : refuse(502, "free_chat_upstream", "The free model did not answer.");
  }

  return { POST };
}