// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FREE_FALLBACK, FREE_SUPPLEMENTAL_TOOLS, FREE_TOOLS } from "@/lib/chat/agent";
import { ARTISAN_COOKING } from "@kb/cooking-training-file";
import ChatClient from "./ChatClient";

const KEY = "sk-or-v1-secretsecretsecretsecret1234";
const PROVIDERS = "everloot.chat.providers.v1";
const FREE = "/api/chat/free/chat/completions";
const NAMES = "/api/chat/free/names";
const HIT = "[item] Linen Cloth\nDropped by humanoids.\nMore: https://everloot.app/database/item/2589\nSource: https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)\n";
/** answer_sources' text for the same item, as Everloot search reads it. */
const EVIDENCE = "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Dropped by humanoids.\n  Source: https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)\n  More: https://everloot.app/database/item/2589";

function sse(events: unknown[]): Response {
  const raw = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(new TextEncoder().encode(raw), { status: 200, headers: { "content-type": "text/event-stream" } });
}

let calls: { url: string; init?: RequestInit }[];

/** This site, with the free proxy answering as `proxy` says, and OpenRouter for a player's own key. */
function api(proxy: "ok" | "limit" = "ok", names: string[] | (() => Promise<Response>) = ["Groq"]) {
  calls = [];
  let turns = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "/api/auth/me") return Response.json({ user: null });
    if (url.startsWith("/schema/mcp/")) return Response.json({ title: "T", inputSchema: { type: "object", properties: {} } });
    if (url.startsWith("/api/tools/answer_sources")) return Response.json({ text: EVIDENCE });
    if (url.startsWith("/api/tools/")) return Response.json({ text: HIT });
    if (url === NAMES) return typeof names === "function" ? names() : Response.json({ names });
    if (url === FREE) {
      if (proxy === "limit") return Response.json({ error: { message: "The free model has reached its limit for now.", code: "free_chat_limit" } }, { status: 429 });
      return turns++ === 0
        ? sse([{ model: "openai/gpt-oss-120b", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_by_name", arguments: "{\"name\":\"Linen Cloth\"}" } }] } }] }])
        : sse([{ choices: [{ delta: { content: "Humanoids drop it." } }] }]);
    }
    if (url === "https://openrouter.ai/api/v1/models") return Response.json({ data: [] });
    if (url === "https://openrouter.ai/api/v1/chat/completions") return sse([{ model: "deepseek/deepseek-v4.1-flash", choices: [{ delta: { content: "Own key answer." } }] }]);
    if (url.startsWith("/search/suggest")) return Response.json({ results: [] });
    throw new Error(`Unexpected request ${url}`);
  }));
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/chat");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const render = async (ui: ReactNode) => { await act(async () => root.render(ui)); await settle(); };
const text = () => container.textContent ?? "";
const textarea = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your question"]')!;
const modelMenu = () => container.querySelector<HTMLSelectElement>('select[aria-label="Model"]');

function setValue(el: HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(el) as object;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

async function send(question: string) {
  await act(async () => setValue(textarea(), question));
  await act(async () => container.querySelector<HTMLFormElement>('form[aria-label="Ask Everloot"]')!.requestSubmit());
  await settle();
}

describe("Everloot (free) on /chat", () => {
  test("Master Cooking goes to Everloot's training data even when free AI is available", async () => {
    api();
    await render(<ChatClient cooking={ARTISAN_COOKING ?? undefined} />);
    await send("Wehere to train Master Cooking.");
    expect(text()).toContain("Dirge Quikcleave");
    expect(text()).toContain("character level 35");
    expect(text()).toContain("12 × Giant Egg");
    expect(container.querySelector('a[href="/tools/professions/cooking#training"]')).not.toBeNull();
    expect(calls.some((c) => c.url === FREE || c.url.startsWith("/api/tools/answer_sources"))).toBe(false);
  });

  test("Cooking cap guidance identifies the character level blocker before the trip to Gadgetzan", async () => {
    api();
    await render(<ChatClient cooking={ARTISAN_COOKING ?? undefined} />);
    await send("I'm level 32 and stuck at 225 Cooking");
    expect(text()).toContain("At character level 32, reach level 35 first. You already meet the 225 Cooking requirement.");
    expect(text().indexOf("reach level 35 first")).toBeLessThan(text().indexOf("Clamlette Surprise"));
    expect(container.querySelector('a[href="/tools/professions/cooking#training"]')).not.toBeNull();
    expect(calls.some((c) => c.url === FREE || c.url.startsWith("/api/tools/answer_sources"))).toBe(false);
  });

  test.each([
    ["Do I have to equip the Drakefire Amulet for Onyxia?", "Keep the Drakefire Amulet in your bags. You can leave it unequipped."],
    ["Are Artisan Craftsman's Writs still daily and how much reputation do they give now?", "300 reputation"],
    ["blasted lands horde flight path retail", "Everloot covers WoW: Forever. This question asks about Retail WoW."],
  ])("%s has a direct reply even with free AI available", async (question, expected) => {
    api();
    await render(<ChatClient />);
    await send(question);
    expect(text()).toContain(expected);
    expect(calls.some((c) => c.url === FREE || c.url.startsWith("/api/tools/answer_sources"))).toBe(false);
    if (question.includes("equip")) expect(text()).not.toContain("Which faction are you playing?");
  });

  test("without a key it is the default mode, says what it is and who sees the question, and keeps search selectable", async () => {
    api();
    await render(<ChatClient />);
    const menu = modelMenu();
    expect(menu?.value).toBe("free");
    expect(Array.from(menu!.options).map((o) => o.textContent)).toEqual(["Everloot Free", "Search only"]);
    expect(text()).toContain("Everloot search takes over when AI is unavailable");
    expect(text()).toContain("send your chat and attached context to Groq");
  });

  test("with two free providers the banner names both", async () => {
    api("ok", ["Groq", "Cloudflare"]);
    await render(<ChatClient />);
    expect(text()).toContain("send your chat and attached context to Groq or Cloudflare");
  });

  test("Send runs the model through the proxy with the free tools only, and shows its answer", async () => {
    api();
    await render(<ChatClient />);
    await send("Where does Linen Cloth drop?");
    const proxied = calls.filter((c) => c.url === FREE);
    expect(proxied).toHaveLength(2);
    const body = JSON.parse(String(proxied[0].init!.body)) as { tools: { function: { name: string } }[] };
    expect(body.tools.map((t) => t.function.name)).toEqual(FREE_TOOLS.filter((name) => !FREE_SUPPLEMENTAL_TOOLS.some((tool) => tool === name)));
    expect(calls.filter((c) => c.url.startsWith("/schema/mcp/"))).toHaveLength(FREE_TOOLS.length);
    expect(calls.some((c) => c.url.startsWith("/api/tools/get_by_name"))).toBe(true);
    expect(text()).toContain("Humanoids drop it.");
  });

  test("at the limit the reply is Everloot search, with one line saying so", async () => {
    api("limit");
    await render(<ChatClient />);
    await send("Where does Linen Cloth drop?");
    expect(text()).toContain(FREE_FALLBACK);
    expect(text()).toContain("Dropped by humanoids.");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  test("choosing Everloot search sends no question to the model", async () => {
    api();
    await render(<ChatClient />);
    await act(async () => setValue(modelMenu()!, "search"));
    expect(text()).toContain("Sourced game data · No AI provider");
    await send("Where does Linen Cloth drop?");
    expect(calls.some((c) => c.url === FREE)).toBe(false);
    expect(calls.some((c) => c.url.startsWith("/api/tools/answer_sources"))).toBe(true);
  });

  test("a key the player added takes precedence over the free model", async () => {
    api();
    sessionStorage.setItem(PROVIDERS, JSON.stringify([{ kind: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }]));
    await render(<ChatClient />);
    await send("Where does Linen Cloth drop?");
    expect(calls.some((c) => c.url === FREE)).toBe(false);
    expect(text()).toContain("Own key answer.");
  });

  test("Opening free chat from Settings bypasses a saved key until the player picks their model", async () => {
    api();
    window.history.replaceState(null, "", "/chat?mode=free");
    sessionStorage.setItem(PROVIDERS, JSON.stringify([{ kind: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }]));
    await render(<ChatClient />);
    expect(modelMenu()?.value).toBe("free");
    await send("Where does Linen Cloth drop?");
    expect(calls.some((c) => c.url === FREE)).toBe(true);
    expect(calls.some((c) => c.url === "https://openrouter.ai/api/v1/chat/completions")).toBe(false);
    await act(async () => setValue(modelMenu()!, "openrouter|deepseek/deepseek-v4.1-flash"));
    await send("What about a second source?");
    expect(text()).toContain("Own key answer.");
  });

  test("the home's question waits in the box with the free model on, signed in or out, and leaves nothing behind", async () => {
    for (const signedIn of [false, true]) {
      api();
      if (signedIn) {
        const base = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (input, init) =>
          String(input) === "/api/auth/me" ? Response.json({ user: { id: "u1", name: "Pat" } }) : base(input, init));
      }
      sessionStorage.setItem(PROVIDERS, JSON.stringify([{ kind: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }]));
      sessionStorage.setItem("everloot.chat.ask.v1", "Where does Linen Cloth drop?");
      await render(<ChatClient />);
      expect(textarea().value).toBe("Where does Linen Cloth drop?");
      expect(document.activeElement).toBe(textarea());
      expect(calls.some((c) => c.url === FREE || c.url === "https://openrouter.ai/api/v1/chat/completions" || c.url.startsWith("/api/tools/"))).toBe(false);
      expect(sessionStorage.getItem("everloot.chat.ask.v1")).toBeNull();
      expect(window.location.href).not.toContain("Linen");
      expect(JSON.stringify(window.history.state ?? null)).not.toContain("Linen");
      await act(async () => root.unmount());
      root = createRoot(container);
    }
  });

  test("the home form's no-JavaScript ?ask= is moved to the tab's storage, never sent", async () => {
    api();
    window.history.replaceState(null, "", `/chat?ask=${encodeURIComponent("Where does Linen Cloth drop?")}`);
    // jsdom cannot reload; the page asks for a clean /chat, and the stored question is what the reload reads.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await render(<ChatClient />);
    error.mockRestore();
    expect(sessionStorage.getItem("everloot.chat.ask.v1")).toBe("Where does Linen Cloth drop?");
    expect(calls.some((c) => c.url === FREE || c.url.startsWith("/api/tools/"))).toBe(false);
    expect(textarea().value).toBe("");
  });

  test("with no storage in the tab, ?ask= waits in the box and leaves no trace in the address or history", async () => {
    api();
    window.history.replaceState(null, "", `/chat?ask=${encodeURIComponent("Where does Linen Cloth drop?")}`);
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await render(<ChatClient />);
    setItem.mockRestore();
    expect(textarea().value).toBe("Where does Linen Cloth drop?");
    expect(document.activeElement).toBe(textarea());
    expect(window.location.search).toBe("");
    expect(JSON.stringify(window.history.state ?? null)).not.toContain("Linen");
    expect(calls.some((c) => c.url === FREE || c.url.startsWith("/api/tools/"))).toBe(false);
  });

  test("while the free model is off, the page is as before: search, no mode menu, no proxy", async () => {
    api("ok", []);
    await render(<ChatClient />);
    expect(modelMenu()).toBeNull();
    expect(text()).toContain("Sourced game data · No AI provider");
    await send("Where does Linen Cloth drop?");
    expect(calls.some((c) => c.url === FREE)).toBe(false);
  });

  test("while the free model is off, a failed search offers Retry and nothing else", async () => {
    api("ok", []);
    const site = fetch;
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => (String(input).startsWith("/api/tools/") ? Promise.reject(new TypeError("offline")) : site(input, init)));
    await render(<ChatClient />);
    await send("What drops Linen Cloth?");
    const retry = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Retry");
    expect(retry?.parentElement?.textContent).toBe("Retry");
  });

  test("a question sent before the site has said who answers waits for it, then uses the free model", async () => {
    let say!: (r: Response) => void;
    api("ok", () => new Promise<Response>((resolve) => { say = resolve; }));
    await render(<ChatClient />);
    expect(text()).toContain("When free AI is on, it can send your chat and attached context to its provider.");
    await send("Where does Linen Cloth drop?");
    expect(calls.some((c) => c.url === FREE || c.url.startsWith("/api/tools/answer_sources"))).toBe(false);
    await act(async () => say(Response.json({ names: ["Groq"] })));
    await settle();
    expect(text()).toContain("Humanoids drop it.");
    expect(text()).toContain("send your chat and attached context to Groq");
  });

  test("when the site cannot say, search answers, and the next question asks again", async () => {
    let up = false;
    api("ok", async () => (up ? Response.json({ names: ["Groq"] }) : new Response("down", { status: 503 })));
    await render(<ChatClient />);
    await send("Where does Linen Cloth drop?");
    expect(calls.some((c) => c.url === FREE)).toBe(false);
    expect(text()).toContain("Dropped by humanoids.");
    up = true;
    await send("Where does Wool Cloth drop?");
    expect(calls.some((c) => c.url === FREE)).toBe(true);
  });
});
