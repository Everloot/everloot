import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { RateLimitStore, UsageCounter } from "../auth/db";
import { ipv6Subscriber } from "../intake-quota";
import { edgeClientIp, onTrustedEdge } from "../platform";
import { FREE_BUDGET, FREE_TOOLS, SYSTEM } from "./agent";
import { FREE_LOW_HEADER, type FreeStopReason } from "./ai-options";
import { CATALOGUE } from "./catalogue";

/**
 * Everloot (free): an OpenAI-compatible POST /chat/completions on this site, in front of a provider's free tier, for
 * /chat visitors with no key of their own. The key lives here, on the server, and never reaches the page. The proxy
 * picks the model, puts Everloot's own system prompt first, offers only the free tools, caps what is written, and
 * sends the provider nothing of the visitor's but the conversation: no cookie, no key, no address.
 *
 * FREE_MODELS below is the order they are tried in; each is on only when its account's env is set:
 * - "first": EVERLOOT_FREE_CHAT_KEY, for Groq's free plan. EVERLOOT_FREE_CHAT_BASE_URL (https only) or
 *   EVERLOOT_FREE_CHAT_MODEL puts one model of the owner's choice in place of Groq's. Groq's caps hold for any
 *   address set there, and one of Cloudflare's turns it off: Workers AI goes only through its own account below.
 * - "cloudflare": EVERLOOT_FREE_CHAT_CF_ACCOUNT_ID, EVERLOOT_FREE_CHAT_CF_TOKEN and EVERLOOT_FREE_CHAT_CF_FREE_PLAN=1,
 *   for Workers AI's free daily Neurons. The last one is the owner's word that the account is on Workers Free, where
 *   Cloudflare itself refuses a call past the day's free Neurons (HTTP 429, code 3036). Workers Paid bills it
 *   instead, whatever used the free ones up, and has no spending limit for Workers AI: this file counts only its own
 *   calls, so without that word the account stays off.
 *
 * A model is asked only when each one before it is at a cap below, refused the call or did not answer in time, before
 * any of the answer reached the page; once it writes its first words or tool call, that call is that model's. The next call of the same answer
 * starts at the top again, so one answer can be the work of several models: its tool calls and results travel as plain
 * OpenAI messages that each of them reads.
 */

export const FREE_DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
export const FREE_DEFAULT_MODEL = "openai/gpt-oss-120b";
/** Cloudflare's own addresses (Workers AI, AI Gateway): refused as provider 1, which has neither the plan check nor the Neuron cap. */
const CLOUDFLARE_HOST = /(^|\.)cloudflare\.com\.?$/i;

/**
 * Completion calls, not answers: one answer is one call plus one per tool round (FREE_BUDGET.rounds), so usually 2
 * or 3. A visitor gets 6 a minute and 18 a day (6 to 9 answers), whichever provider answers: five visitors at their
 * limit use Groq's day of 90 calls, where one of 45 would have let two do it.
 *
 * The whole site has caps too, a tenth under each free tier for a day, counted from 00:00 UTC, when Cloudflare's free
 * day starts:
 *
 * - Groq's free plan has a row for each model, the same for both here: 10 requests and 8,000 tokens a minute, 100
 *   requests and 200,000 tokens a day (console.groq.com/docs/rate-limits). Each model is counted on its own: 90 calls
 *   and 180,000 tokens a day, and the published numbers for the minute. A call reserves its estimated tokens before
 *   it is sent; what it really used replaces that when the answer ends. Text that takes more tokens than estimated
 *   can so end a little over a token cap, which stops the calls after it, and Groq's own limit stands behind it. A call that does not fit in what is left of
 *   the minute goes to the next model. The minutes here are the clock's, so two busy ones side by side can pass
 *   Groq's own sliding limit; its 429 then hands the call on too, and that model is left alone for the rest of the minute.
 * - Cloudflare gives an account 10,000 free Neurons a day for all its models (developers.cloudflare.com/workers-ai/platform/pricing).
 *   They share one cap of 9,000. A call reserves the most it can cost: one token for every byte of its request,
 *   `templateTokens` for what the model's chat template adds, and all it may write. What it really used replaces that
 *   when the answer ends and says so; otherwise the reservation stays. A request over `cloudflareBytes` skips Cloudflare.
 *
 * Past every model, the page shows Everloot search.
 */
export const FREE_CHAT_LIMITS = {
  perMinute: 6, perDay: 18,
  groq: { callsPerDay: 90, tokensPerDay: 180_000, callsPerMinute: 10, tokensPerMinute: 8_000 },
  cloudflare: { neuronsPerDay: 9_000 },
  cloudflareBytes: 40_000,
  templateTokens: 500,
} as const;

interface FreeModel {
  account: "first" | "cloudflare";
  model: string;
  /** What a million tokens cost, where the free tier is counted in Neurons. */
  neurons?: { input: number; output: number };
  /** Fields only this model is sent, each documented by its provider. */
  extra: Record<string, unknown>;
}

/**
 * The free models, in the order they are tried. Adding one is one entry; the caps come with its account. Provisional:
 * the order comes from published specs, prices and limits, and answers were not compared yet.
 *
 * All of them think before they write, and that counts against max_tokens: Groq's are asked for little of it
 * (console.groq.com/docs/reasoning), Cloudflare's for none (`enable_thinking` in each model's schema on
 * developers.cloudflare.com/workers-ai/models), or a short answer could end before its first word.
 */
export const FREE_MODELS: readonly FreeModel[] = [
  { account: "first", model: FREE_DEFAULT_MODEL, extra: { reasoning_effort: "low" } },
  { account: "first", model: "openai/gpt-oss-20b", extra: { reasoning_effort: "low" } },
  { account: "cloudflare", model: "@cf/zai-org/glm-4.7-flash", neurons: { input: 5_500, output: 36_400 }, extra: { chat_template_kwargs: { enable_thinking: false } } },
  { account: "cloudflare", model: "@cf/google/gemma-4-26b-a4b-it", neurons: { input: 9_091, output: 27_273 }, extra: { chat_template_kwargs: { enable_thinking: false } } },
];

const DAY = 86_400;
const MAX_BODY = 96_000;
const MAX_MESSAGES = 40;
const MAX_CONTENT = 12_000;
const MAX_TOOL_CHARS = 4_000;
/** How long a model has to write its first words or tool call before the next one is asked. All of them together get twice that. */
const START_TIMEOUT_MS = 15_000;

/** What the whole site may ask of one count. A day is a UTC date; a minute is the clock's. */
export interface SiteLimits { callsPerDay?: number; neuronsPerDay?: number; tokensPerDay?: number; callsPerMinute?: number; tokensPerMinute?: number }

export interface FreeProvider {
  /** Names its caps' keys. Models with the same one share them. */
  id: string;
  /** Shown on /chat and on each answer it writes. */
  name: string;
  key: string;
  baseUrl: string;
  model: string;
  limits: SiteLimits;
  neurons?: FreeModel["neurons"];
  extra: FreeModel["extra"];
  /** The largest request it is sent, in bytes; a longer one skips it. */
  maxBytes?: number;
}

type Account = Omit<FreeProvider, "model" | "neurons" | "extra">;

function firstAccount(env: Record<string, string | undefined>): Account | null {
  const key = env.EVERLOOT_FREE_CHAT_KEY?.trim();
  if (!key) return null;
  const baseUrl = (env.EVERLOOT_FREE_CHAT_BASE_URL?.trim() || FREE_DEFAULT_BASE_URL).replace(/\/+$/, "");
  let url: URL;
  try { url = new URL(baseUrl); } catch { return null; }
  if (url.protocol !== "https:" || CLOUDFLARE_HOST.test(url.hostname)) return null;
  const name = CATALOGUE.find((p) => p.baseUrl === baseUrl)?.name ?? url.host;
  return { id: name.toLowerCase(), name, key, baseUrl, limits: FREE_CHAT_LIMITS.groq };
}

function cloudflareAccount(env: Record<string, string | undefined>): Account | null {
  const account = env.EVERLOOT_FREE_CHAT_CF_ACCOUNT_ID?.trim() ?? "";
  const key = env.EVERLOOT_FREE_CHAT_CF_TOKEN?.trim();
  if (!/^[0-9a-f]{32}$/i.test(account) || !key || env.EVERLOOT_FREE_CHAT_CF_FREE_PLAN?.trim() !== "1") return null;
  return {
    id: "cloudflare", name: "Cloudflare", key, baseUrl: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1`,
    limits: FREE_CHAT_LIMITS.cloudflare, maxBytes: FREE_CHAT_LIMITS.cloudflareBytes,
  };
}

/** The free models that are on, in the order they are tried. */
export function freeChatProviders(env: Record<string, string | undefined> = process.env): FreeProvider[] {
  const first = firstAccount(env);
  const cloudflare = cloudflareAccount(env);
  const onGroq = first?.baseUrl === FREE_DEFAULT_BASE_URL;
  const chosen = env.EVERLOOT_FREE_CHAT_MODEL?.trim() || (onGroq ? null : FREE_DEFAULT_MODEL);
  const groqs = FREE_MODELS.filter((m) => m.account === "first");
  // A model or an address of the owner's own stands alone. What a listed model is sent, only Groq is known to take.
  const firsts = chosen ? [{ model: chosen, extra: (onGroq && groqs.find((m) => m.model === chosen)?.extra) || {} }] : groqs;
  return [
    // Groq counts each model on its own, Cloudflare all of them together. The default model keeps the plain name it was
    // counted under when it stood alone, so its day goes on when the list arrives.
    ...(first ? firsts.map(({ model, extra }) => ({ ...first, id: model === FREE_DEFAULT_MODEL ? first.id : `${first.id}:${model}`, model, extra })) : []),
    ...(cloudflare ? FREE_MODELS.filter((m) => m.account === "cloudflare").map(({ model, neurons, extra }) => ({ ...cloudflare, model, neurons, extra })) : []),
  ];
}

/** What the /chat page is told: the names of the providers that are on, in order, each once. Never a key. */
export function freeChatNames(env: Record<string, string | undefined> = process.env): string[] {
  return [...new Set(freeChatProviders(env).map((p) => p.name))];
}

/** One question takes up to this many calls, so fewer left may not cover the next one. */
const LOW_CALLS = FREE_BUDGET.rounds + 1;
/** Said when a limit does not name its own end. */
const RETRY_SECONDS = 60;

type Code = "free_chat_off" | "free_chat_bad_request" | "free_chat_limit" | "free_chat_unavailable" | "free_chat_upstream";

function refuse(status: number, code: Code, message: string, reason: FreeStopReason, retryAfter?: number | string | null): Response {
  const headers: Record<string, string> = { "cache-control": "no-store" };
  if (retryAfter !== undefined && retryAfter !== null && /^\d+$/.test(String(retryAfter))) headers["retry-after"] = String(retryAfter);
  return Response.json({ error: { message, code, reason } }, { status, headers });
}

interface Message { role: "user" | "assistant" | "tool"; content: string | null; tool_calls?: unknown[]; tool_call_id?: string }

const secondsLeftToday = (ms: number) => Math.max(1, Math.ceil((DAY * 1000 - (ms % (DAY * 1000))) / 1000));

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

/** `done`, on a day's budget: the key of what its ended calls used, without the calls still being answered. */
interface Budget { key: string; amount: number; max: number; unit: keyof Cost; resetMs: number; done?: string }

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
  const inDay = (unit: keyof Cost, max?: number) => ({ key: `daily:${site}:${unit}:${date}`, amount: cost[unit], max, unit, resetMs: dayEnds, done: `daily:${site}:done-${unit}:${date}` });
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

/** Splits a stream's chunks into lines; called without one at the end, it gives the last line. */
function lineReader(): (chunk?: Uint8Array) => string[] {
  const decoder = new TextDecoder();
  let rest = "";
  return (chunk) => {
    const lines = (rest + decoder.decode(chunk, { stream: chunk !== undefined })).split("\n");
    rest = chunk ? lines.pop()! : "";
    return lines;
  };
}

/**
 * What a stream's line says of its answer: "output" for words or a tool call, which the page can use; "over" for its
 * end, a finish or an error; null for anything else, such as a role or a thought.
 */
function lineSays(line: string): "output" | "over" | null {
  if (/^event:\s*error\s*$/.test(line)) return "over";
  if (!line.startsWith("data:")) return null;
  const data = line.slice(5).trim();
  if (data === "[DONE]") return "over";
  try {
    const chunk = JSON.parse(data) as {
      error?: unknown; x_groq?: { error?: unknown } | null;
      choices?: { delta?: { content?: unknown; tool_calls?: unknown }; finish_reason?: unknown }[];
    } | null;
    const choice = chunk?.choices?.[0];
    const { content, tool_calls: calls } = choice?.delta ?? {};
    if ((typeof content === "string" && content.trim() !== "") || (Array.isArray(calls) && calls.length > 0)) return "output";
    return chunk?.error || chunk?.x_groq?.error || choice?.finish_reason ? "over" : null;
  } catch { return null; }
}

/** Settles as `work` does, but rejects as soon as `signal` aborts. */
function until<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

/**
 * Waits for a stream's first output, then gives the whole stream back, that wait included. Null when it says it is over,
 * ends, breaks or is aborted before any: a provider can say so and still leave the connection open.
 */
async function started(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<ReadableStream<Uint8Array> | null> {
  const reader = body.getReader();
  const lines = lineReader();
  const seen: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await until(signal, reader.read());
      if (value) seen.push(value);
      const says = lines(value).map(lineSays).find((s) => s !== null) ?? (done ? "over" : null);
      if (says === "output") break;
      if (says === "over") throw new Error("no answer");
    }
  } catch {
    void reader.cancel().catch(() => {});
    return null;
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const first = seen.shift();
      if (first) return controller.enqueue(first);
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** Passes the stream through untouched. When it ends whole, `ended` hears what it used; a broken or stopped one keeps its reservation. */
function metered(body: ReadableStream<Uint8Array>, ended: (used: Usage | null) => Promise<void>): ReadableStream<Uint8Array> {
  const lines = lineReader();
  let used: Usage | null = null;
  const read = (chunk?: Uint8Array) => { for (const line of lines(chunk)) used = usedTokens(line) ?? used; };
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      read(chunk);
    },
    flush() { read(); return ended(used); },
  }));
}

/** `account`: the refusal is for every model of the account, not just this one. */
type Attempt = { answer: ReadableStream<Uint8Array>; type: string } | { next: "limit"; retryAfter: string | null; account: boolean } | { next: "failed" };

/** Cloudflare's code for "the account used up its free day". Its other 429, 3040, is one model short of room (developers.cloudflare.com/workers-ai/platform/errors). */
const CF_DAY_USED = /"code"\s*:\s*"?3036\b/;

export function createFreeChat(deps: { env?: Record<string, string | undefined>; store: () => RateLimitStore & UsageCounter; send?: typeof fetch; timeoutMs?: number; now?: () => number; later?: (work: Promise<unknown>) => void }) {
  const env = deps.env ?? process.env;
  const send = deps.send ?? fetch;
  const timeoutMs = deps.timeoutMs ?? START_TIMEOUT_MS;
  const now = deps.now ?? Date.now;
  /** Keeps work going that the reply does not wait for. */
  const later = deps.later ?? (() => {});

  /**
   * One model, until its first words or tool call. Anything but those hands the call on, and nothing has reached the
   * page yet. Headers alone are no answer: a model can send them and then stall.
   * That includes a refusal: a model its provider retired, a tool call Groq finds malformed (400), or a request over
   * what it takes at once (413) says nothing about the next model.
   */
  async function attempt(p: FreeProvider, body: string, req: Request, waitMs: number): Promise<Attempt> {
    const timer = new AbortController();
    const clock = setTimeout(() => timer.abort(), waitMs);
    const signal = AbortSignal.any([req.signal, timer.signal]);
    try {
      const upstream = await send(`${p.baseUrl}/chat/completions`, {
        method: "POST",
        // Only these two headers, and only this provider's key: nothing of the visitor's request goes on.
        headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
        body,
        signal,
        cache: "no-store",
      });
      // The provider's own words can name its account; the page gets ours.
      if (upstream.status === 429) {
        const account = p.id === "cloudflare" && CF_DAY_USED.test(await until(signal, upstream.text()).catch(() => ""));
        return { next: "limit", retryAfter: upstream.headers.get("retry-after"), account };
      }
      const answer = upstream.ok && upstream.body ? await started(upstream.body, signal) : null;
      return answer ? { answer, type: upstream.headers.get("content-type") ?? "text/event-stream" } : { next: "failed" };
    } catch {
      return { next: "failed" };
    } finally {
      clearTimeout(clock);
    }
  }

  /** Takes a call that is not sent out of every count it was in. */
  const release = (store: UsageCounter, held: Budget[]) => store.add(held.map(({ key, amount }) => ({ key, amount: -amount })));

  /**
   * Counts a call against every site limit of its provider before it is sent, in one statement, so concurrent calls
   * cannot share the last place. Past any limit it is all given back, and `full` says in how many seconds to retry;
   * `day` when a whole day's is used up: ended calls alone leave no room for even `least`, the shortest question.
   * A call still being answered holds the most it can use and gives back the rest, so it closes no day by itself.
   * When the minute or the date turned while the store answered, the call would be sent in a period that did not
   * count it: that is given back too, and it is counted again.
   */
  async function reserve(store: UsageCounter, p: FreeProvider, cost: Cost, least: Cost): Promise<{ held: Budget[] } | { full: number; day: boolean }> {
    for (let tries = 0; tries < 3; tries++) {
      const at = now();
      const held = budgets(p, cost, at);
      const counts = await store.add(held.map(({ key, amount }) => ({ key, amount })));
      const over = held.filter((b, i) => counts[i] > b.max);
      const turned = minuteOf(now()) !== minuteOf(at);
      if (over.length === 0 && !turned) return { held };
      const days = held.flatMap((b) => (b.done ? [{ ...b, done: b.done }] : []));
      const left = await store.add([...held.map(({ key, amount }) => ({ key, amount: -amount })), ...days.map((b) => ({ key: b.done, amount: 0 }))]);
      if (turned) continue;
      const ended = new Map(days.map((b, i) => [b.key, left[held.length + i]]));
      const waits = over.map((b) => (b.done && ended.get(b.key)! + b.amount <= b.max ? RETRY_SECONDS : Math.ceil((b.resetMs - at) / 1000)));
      return { full: Math.max(...waits), day: days.some((b) => ended.get(b.key)! + least[b.unit] > b.max) };
    }
    return { full: 1, day: false };
  }

  /**
   * Puts what an ended call used in place of what it reserved, and counts it as done. Without `used` the reservation
   * stands for it. A failure leaves the reservation, which is the safe side.
   */
  async function settle(store: UsageCounter, p: FreeProvider, held: Budget[], used: Usage | null): Promise<void> {
    const real = used && { tokens: used.total, neurons: neurons(p, used.input, used.output) };
    const changes = held.flatMap((b) => {
      const amount = !real || b.unit === "calls" ? b.amount : real[b.unit];
      return [...(amount === b.amount ? [] : [{ key: b.key, amount: amount - b.amount }]), ...(b.done && amount > 0 ? [{ key: b.done, amount }] : [])];
    });
    await store.add(changes).catch(() => {});
  }

  async function POST(req: Request): Promise<Response> {
    const providers = freeChatProviders(env);
    if (providers.length === 0) return refuse(404, "free_chat_off", "The free model is off.", "off");

    const raw = await req.text();
    if (raw.length > MAX_BODY) return refuse(413, "free_chat_bad_request", "The conversation is too long for the free model.", "busy");
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return refuse(400, "free_chat_bad_request", "The request is not JSON.", "busy"); }
    const messages = body && typeof body === "object" ? readMessages(body.messages) : null;
    const tools = messages ? readTools(body.tools) : null;
    if (!messages || !tools) return refuse(400, "free_chat_bad_request", "The request is not a chat the free model takes.", "busy");
    const asked = typeof body.max_tokens === "number" && body.max_tokens > 0 ? Math.floor(body.max_tokens) : FREE_BUDGET.maxTokens;

    // The visitor's limits count once per completion call, whichever provider answers. The address is kept only as a keyed hash.
    const address = clientAddress(req, env);
    if (!address) return refuse(503, "free_chat_unavailable", "The free model is not available right now.", "busy");
    const visitor = createHmac("sha256", providers[0].key).update(`free-chat:${address}`).digest("hex").slice(0, 32);
    // Counting is part of the wait: a slow store must not hold the reply past the deadline either.
    const deadline = performance.now() + 2 * timeoutMs;
    const left = () => Math.min(timeoutMs, deadline - performance.now());
    const stop = AbortSignal.any([req.signal, AbortSignal.timeout(2 * timeoutMs)]);
    let store: RateLimitStore & UsageCounter;
    let low = false;
    try {
      store = deps.store();
      for (const [key, window, max, message, reason] of [
        [`free-chat:minute:${visitor}`, 60, FREE_CHAT_LIMITS.perMinute, "You have asked the free model a lot this minute. Try again shortly.", "visitor_minute"],
        [`daily:free-chat:${visitor}`, DAY, FREE_CHAT_LIMITS.perDay, "You have used today's free answers.", "visitor_day"],
      ] as const) {
        const r = await until(stop, store.consume(key, { window, max }));
        if (!r.allowed) return refuse(429, "free_chat_limit", message, reason, r.retryAfter ?? RETRY_SECONDS);
        if (reason === "visitor_day") low = r.remaining !== undefined && r.remaining < LOW_CALLS;
      }
    } catch {
      return refuse(503, "free_chat_unavailable", "The free model is not available right now.", "busy");
    }

    let limited = false;
    /** How many of the models had their whole day used up: only when that is all of them is the day over for everybody. */
    let dayOver = 0;
    let retryAfter: number | null = null;
    const atLimit = (seconds: number | null) => {
      limited = true;
      if (seconds !== null) retryAfter = Math.min(retryAfter ?? seconds, seconds);
    };
    const maxTokens = Math.min(asked, FREE_BUDGET.maxTokens);
    /** Accounts whose provider said their day is used up: another model of one would hear the same. */
    const usedUp = new Set<string>();
    for (const p of providers) {
      if (left() <= 0) break;
      if (usedUp.has(p.id)) { dayOver++; continue; }
      const bodyOf = (chat: typeof messages, offered: typeof tools) => JSON.stringify({
        model: p.model,
        messages: [{ role: "system", content: SYSTEM }, ...chat],
        ...(offered.length ? { tools: offered } : {}),
        max_tokens: maxTokens,
        ...p.extra,
        stream: true,
        // The last chunk then says what the call used.
        stream_options: { include_usage: true },
      });
      const upstreamBody = bodyOf(messages, tools);
      const bytes = new TextEncoder().encode(upstreamBody).length;
      const cost = reservation(p, bytes, maxTokens);
      const least = reservation(p, new TextEncoder().encode(bodyOf([], [])).length, maxTokens);
      if (p.maxBytes !== undefined && bytes > p.maxBytes) continue;
      if (p.limits.tokensPerMinute !== undefined && cost.tokens > p.limits.tokensPerMinute) continue;
      let held: Budget[];
      const counting = reserve(store, p, cost, least);
      /** For a call that is not sent after all: out of the counts again, once it is in them. */
      const takeBack = () => later(counting.then((r) => ("held" in r ? release(store, r.held) : undefined)).catch(() => {}));
      try {
        const r = await until(stop, counting);
        if ("full" in r) { atLimit(r.full); if (r.day) dayOver++; continue; }
        held = r.held;
      } catch {
        if (!stop.aborted) continue; // Not counted, so not asked.
        takeBack();
        break;
      }
      const waitMs = left();
      if (waitMs <= 0 || stop.aborted) {
        takeBack();
        break;
      }
      const r = await attempt(p, upstreamBody, req, waitMs);
      if ("answer" in r) {
        // The work after the stream starts from a promise made here, so it still has this request's context.
        let done!: (used: Usage | null) => void;
        const settled = new Promise<Usage | null>((resolve) => { done = resolve; }).then((used) => settle(store, p, held, used));
        return new Response(metered(r.answer, (used) => { done(used); return settled; }), {
          status: 200,
          headers: { "content-type": r.type, "cache-control": "no-store", "x-everloot-provider": p.name, ...(low ? { [FREE_LOW_HEADER]: "1" } : {}) },
        });
      }
      if (r.next === "limit") {
        atLimit(r.retryAfter !== null && /^\d+$/.test(r.retryAfter) ? Number(r.retryAfter) : null);
        if (r.account) { usedUp.add(p.id); dayOver++; }
        // It used no tokens; and nobody else asks this model again this minute.
        const block = held.find((b) => b.unit === "calls" && b.max === p.limits.callsPerMinute);
        const noted = settle(store, p, held, NOTHING)
          .then(() => (block ? store.add([{ key: block.key, amount: block.max }]) : undefined)).catch(() => {});
        later(noted);
        await until(stop, noted).catch(() => {});
      } else later(settle(store, p, held, null)); // What it used is not known.
      if (req.signal.aborted) break;
    }
    // Every daily count starts again at 00:00 UTC, whatever a provider said about its own wait.
    if (dayOver === providers.length) return refuse(429, "free_chat_limit", "The free model has reached its limit for today.", "site_day", secondsLeftToday(now()));
    return limited
      ? refuse(429, "free_chat_limit", "The free model has reached its limit for now.", "busy", retryAfter ?? RETRY_SECONDS)
      : refuse(502, "free_chat_upstream", "The free model did not answer.", "busy");
  }

  return { POST };
}