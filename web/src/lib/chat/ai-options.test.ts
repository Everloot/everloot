// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from "vitest";
import {
  aiText, faultOf, freeAnswers, freeSignal, freeStateOf, FREE_LOW_HEADER, limitAfter, looksLikeKey, noticeKey, ProviderError, providerFault,
  readClosedNotices, readFreeLimit, redactKeys, writeClosedNotices, writeFreeLimit, type AiTextId, type FreeStopReason,
} from "./ai-options";

const NOON = Date.UTC(2026, 11, 23, 12);
const MIDNIGHT = Date.UTC(2026, 11, 24);
const stop = (reason: unknown, retry?: string) =>
  Response.json({ error: { message: "m", code: "free_chat_limit", reason } }, { status: 429, headers: retry ? { "retry-after": retry } : {} });

beforeEach(() => sessionStorage.clear());

describe("why free AI stopped", () => {
  test("an answer says only whether few are left", async () => {
    expect(await freeSignal(new Response("ok"), NOON)).toEqual({ reason: null, retryAt: null, low: false });
    expect(await freeSignal(new Response("ok", { headers: { [FREE_LOW_HEADER]: "1" } }), NOON)).toEqual({ reason: null, retryAt: null, low: true });
  });

  test.each(["visitor_minute", "visitor_day", "site_day", "busy", "off"] as FreeStopReason[])("%s is read with its wait, and the body stays readable", async (reason) => {
    const res = stop(reason, "30");
    expect(await freeSignal(res, NOON)).toEqual({ reason, retryAt: NOON + 30_000, low: false });
    expect(await res.json()).toHaveProperty("error.reason", reason);
  });

  test("an unknown reason, or an answer that is not ours, is a busy moment and never a used-up day", async () => {
    for (const res of [stop("something_new"), stop(undefined), new Response("<html>", { status: 502 })])
      expect((await freeSignal(res, NOON)).reason).toBe("busy");
  });

  test("a stop lasts until its own end, or a sensible one when it names none; busy and off leave no limit", () => {
    const after = (reason: FreeStopReason | null, retryAt: number | null = null, low = false) => limitAfter({ reason, retryAt, low }, NOON);
    expect(after("visitor_minute")).toEqual({ reason: "visitor_minute", retryAt: NOON + 60_000 });
    expect(after("visitor_day")).toEqual({ reason: "visitor_day", retryAt: MIDNIGHT });
    expect(after("site_day", NOON + 5)).toEqual({ reason: "site_day", retryAt: NOON + 5 });
    expect(after(null, null, true)).toEqual({ reason: "low", retryAt: MIDNIGHT });
    for (const none of [after("busy", NOON + 5), after("off"), after(null)]) expect(none).toBeNull();
  });

  test("each state, and which of them still answer", () => {
    const at = (reason: "visitor_minute" | "visitor_day" | "site_day" | "low") => freeStateOf(["Groq"], { reason, retryAt: NOON + 1 }, NOON);
    expect(freeStateOf(null, null, NOON)).toBe("unknown");
    expect(freeStateOf([], { reason: "visitor_day", retryAt: MIDNIGHT }, NOON)).toBe("off");
    expect([at("visitor_minute"), at("visitor_day"), at("site_day"), at("low")]).toEqual(["minute", "out", "outall", "low"]);
    expect(freeStateOf(["Groq"], { reason: "visitor_day", retryAt: NOON }, NOON)).toBe("on");
    expect((["on", "low", "unknown", "out", "outall", "minute", "off"] as const).filter(freeAnswers)).toEqual(["on", "low"]);
  });
});

describe("what the tab remembers", () => {
  test("a limit is forgotten when it ends, and a damaged one is ignored", () => {
    writeFreeLimit({ reason: "visitor_day", retryAt: MIDNIGHT });
    expect(readFreeLimit(NOON)).toEqual({ reason: "visitor_day", retryAt: MIDNIGHT });
    expect(readFreeLimit(MIDNIGHT)).toBeNull();
    for (const bad of ["{", "7", '{"reason":"x","retryAt":9e15}', '{"reason":"low"}']) {
      sessionStorage.setItem("everloot.free.limit.v1", bad);
      expect(readFreeLimit(NOON)).toBeNull();
    }
  });

  test("a closed notice returns the next day, and each short break is a new one", () => {
    const day = noticeKey("low", null, NOON);
    writeClosedNotices([day]);
    expect(readClosedNotices(NOON)).toEqual([day]);
    expect(readClosedNotices(MIDNIGHT)).toEqual([]);
    const pause = (retryAt: number) => noticeKey("minute", { reason: "visitor_minute", retryAt }, NOON);
    expect(pause(1)).not.toBe(pause(2));
  });
});

describe("keys in text", () => {
  const KEYS = ["sk-or-v1-notarealkeynotareal1234", "sk-ant-api03-notarealkey1234", "gsk_notarealkeynotareal1234", "AIzaSyNotARealKeyNotARealKeyNotAReal12", "sk-1234567890abcdefghij", "sk-notarealkeylettersonly"];
  test("each provider's key is seen, and a game question is not one", () => {
    for (const key of KEYS) expect(looksLikeKey(`my key is ${key} ok?`), key).toBe(true);
    for (const words of ["Where does Linen Cloth drop?", "task-force-commander-of-the-alliance", "What is sk-item?", "risk-reward-of-questing-in-stranglethorn-vale-at-30"])
      expect(looksLikeKey(words), words).toBe(false);
  });

  test("a provider's message loses the whole key and any masked one", () => {
    for (const key of KEYS) expect(redactKeys(`Bad key ${key}.`)).not.toContain(key.slice(-10));
    expect(redactKeys("Bad key odd-shape-key-77.", "odd-shape-key-77")).toBe("Bad key [key].");
    expect(redactKeys("Incorrect API key provided: sk-proj-ab***wxyz.")).not.toMatch(/wxyz|ab\*/);
    expect(redactKeys("Incorrect API key: sk-ab\u2022\u2022\u2022wxyz")).not.toContain("wxyz");
  });
});

describe("the player's own provider failed", () => {
  const err = (status: number | null, detail = "") => new ProviderError("P", status, detail);
  test.each([
    ["openrouter", err(401), "err.401"], ["groq", err(400, "Invalid API Key"), "err.401"],
    ["openrouter", err(402), "err.402"], ["anthropic", err(400, "Your credit balance is too low"), "err.402b"],
    ["groq", err(429), "err.429"], ["openrouter", err(404, "No endpoints found matching your data policy"), "err.privacy"],
    ["groq", err(503), "err.down"], ["groq", err(null, "Failed to fetch"), "err.down"], ["groq", new Error("x"), "err.down"],
  ])("%s %s reads as %s", (kind, error, id) => expect(providerFault(kind, error)).toBe(id));

  test("the provider's words are shown without the key; the browser's own only for a model on this computer", () => {
    expect(faultOf("groq", "Groq", err(401, "No to my-own-key-1"), "my-own-key-1")).toEqual({ id: "err.401", provider: "Groq", detail: "No to [key]" });
    expect(faultOf("groq", "Groq", err(null, "Failed to fetch"), "k")).toEqual({ id: "err.down", provider: "Groq" });
    expect(faultOf("ollama", "Ollama", err(null, "Failed to fetch"), "")).toHaveProperty("detail", "Failed to fetch");
  });
});

test("Spanish has one name for free AI, and an accepted key is said as in English", () => {
  for (const id of ["free.data", "help.free"] as const) expect(aiText(true, id, { names: "Groq" })).toMatch(/^La IA gratis puede enviar tu chat y el contexto adjunto a Groq\./);
  expect(aiText(false, "msg.works", { provider: "Groq" })).toBe("Groq accepted the key.");
  expect(aiText(true, "msg.works", { provider: "Groq" })).toBe("Groq aceptó la clave.");
});

test("no line on free AI holds a number, a price or a countdown, in either language", () => {
  const ids: AiTextId[] = ["free.on", "free.low", "free.out", "free.outall", "free.off", "free.unknown", "free.data", "note.out", "note.outall", "note.minute", "note.busy", "help.free", "help.search"];
  for (const id of ids) for (const spanish of [false, true]) expect(aiText(spanish, id)).not.toMatch(/\d|[$€%]|UTC|midnight|medianoche/i);
  expect(aiText(true, "key.title")).not.toBe(aiText(false, "key.title"));
});
