// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { writeFreeLimit, aiText, FREE_LOW_HEADER, type AiTextId } from "@/lib/chat/ai-options";
import ChatClient from "./ChatClient";
import ChatKeys from "./ChatKeys";

const KEY = "sk-or-v1-secretsecretsecretsecret1234";
const PROVIDERS = "everloot.chat.providers.v1";
const FREE = "/api/chat/free/chat/completions";
const OWN = "https://openrouter.ai/api/v1/chat/completions";
const HIT = "[item] Linen Cloth\nDropped by humanoids.\nMore: https://everloot.app/database/item/2589\nSource: https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)\n";
const EVIDENCE = "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Dropped by humanoids.\n  Source: https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)\n  More: https://everloot.app/database/item/2589";
const ASK = "Where does Linen Cloth drop?";

type Reply = () => Response | Promise<Response>;
const says = (content: string, headers: Record<string, string> = {}): Reply => () =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { "content-type": "text/event-stream", ...headers } });
const stops = (reason: string, status = 429): Reply => () =>
  Response.json({ error: { message: "The free model has reached its limit for now.", code: "free_chat_limit", reason } }, { status, headers: { "retry-after": "600" } });

let calls: { url: string; init?: RequestInit }[];
let container: HTMLDivElement;
let root: Root;

/** This site, whose free AI and the player's own provider answer as told. */
function api({ free = says("Humanoids drop it."), own = says("Own key answer."), names = ["Groq"] }: { free?: Reply; own?: Reply; names?: string[] | null } = {}) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "/api/auth/me") return Response.json({ user: null });
    if (url.startsWith("/schema/mcp/")) return Response.json({ title: "T", inputSchema: { type: "object", properties: {} } });
    if (url.startsWith("/api/tools/")) return Response.json({ text: url.includes("answer_sources") ? EVIDENCE : HIT });
    if (url === "/api/chat/free/names") return names ? Response.json({ names }) : new Promise<Response>(() => {});
    if (url === FREE) return free();
    if (url === OWN) return own();
    if (url === "https://openrouter.ai/api/v1/models") return Response.json({ data: [] });
    if (url.startsWith("/search/suggest")) return Response.json({ results: [] });
    throw new Error(`Unexpected request ${url}`);
  }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/chat");
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const render = async (ui: ReactNode) => { await act(async () => root.render(ui)); await settle(); };
const reopen = async (ui: ReactNode) => { await act(async () => root.unmount()); root = createRoot(container); await render(ui); };
const text = () => container.textContent ?? "";
const box = () => container.querySelector<HTMLTextAreaElement>("form textarea")!;
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label || b.getAttribute("aria-label") === label);
const click = async (label: string) => {
  const b = button(label);
  if (!b) throw new Error(`No button "${label}"`);
  await act(async () => { b.focus(); b.click(); });
  await settle();
};
/** The notice above the box: the line beside its own close button. */
const status = () => (button("Hide this notice") ?? button("Ocultar este aviso"))?.parentElement?.querySelector('p[role="status"]')?.textContent ?? null;
const asked = (url: string) => calls.filter((c) => c.url === url).length;
const openDialog = () => container.querySelector("dialog[open]");
const ownKey = () => sessionStorage.setItem(PROVIDERS, JSON.stringify([{ kind: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }]));

async function send(question = ASK) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), question);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => box().closest("form")!.requestSubmit());
  await settle();
}

const LANGUAGES = [["English", false], ["Spanish", true]] as const;

describe.each(LANGUAGES)("the choices in %s", (_, spanish) => {
  const say = (id: AiTextId, fill?: Record<string, string>) => aiText(spanish, id, fill);
  const data = say("free.data", { names: "Groq" });

  test.each([
    ["on", ["Groq"], ["free.on"], true], ["low", ["Groq"], ["free.low"], true], ["minute", ["Groq"], ["free.on"], false],
    ["out", ["Groq"], ["free.out"], false], ["outall", ["Groq"], ["free.outall"], false], ["off", [], ["free.off"], false], ["unknown", null, ["free.unknown"], false],
  ] as const)("free AI %s", async (state, names, lines, sends) => {
    api();
    await render(<ChatKeys names={names} state={state} mode="provider" spanish={spanish} onFree={() => {}} onSearch={() => {}} onUse={() => {}} />);
    for (const id of lines) expect(text()).toContain(say(id));
    // Who gets the chat is named only while it can still go there.
    if (sends) expect(text()).toContain(data);
    if (state === "off" || state === "unknown") expect(text()).not.toContain(data);
    expect(Boolean(button(say("free.search")))).toBe(["out", "outall", "off"].includes(state));
    // The own key is there in every state, and OpenRouter's sign-in is not offered yet.
    expect(button(say("key.add"))).toBeTruthy();
    expect(container.querySelectorAll("h3")).toHaveLength(2);
    expect(text()).not.toMatch(/ChatGPT|Claude Pro|Connect OpenRouter|Conectar OpenRouter/);
  });
});

describe.each(LANGUAGES)("the notice above the box in %s", (_, spanish) => {
  const say = (id: AiTextId, fill?: Record<string, string>) => aiText(spanish, id, fill);
  // The chat answers in the question's language, and its controls follow.
  const [first, next] = spanish ? ["¿Dónde sale la tela de lino?", "¿Y dónde sale la tela de seda?"] : [ASK, "Where does Silk Cloth drop?"];
  beforeEach(() => { vi.spyOn(navigator, "language", "get").mockReturnValue(spanish ? "es-PR" : "en-US"); });

  test.each([
    ["visitor_day", "note.out", "help.search"], ["site_day", "note.outall", "help.search"],
    ["visitor_minute", "note.minute", "help.search"], ["busy", "note.busy", "help.free"],
  ] as const)("%s: search answers, the reason is said, and the box stays open", async (reason, note, help) => {
    api({ free: stops(reason) });
    await render(<ChatClient />);
    expect(status()).toBeNull();
    await send(first);
    expect(text()).toContain("Dropped by humanoids.");
    expect(status()).toBe(say(note));
    expect(text()).toContain(say(help, { names: "Groq" }));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(box().disabled).toBe(false);
    // A stop this tab knows of is not asked again; a busy moment is.
    await send(next);
    expect(asked(FREE)).toBe(reason === "busy" ? 2 : 1);
  });

  test("running low: the answer is the AI's, and so is the next one", async () => {
    api({ free: says("Humanoids drop it.", { [FREE_LOW_HEADER]: "1" }) });
    await render(<ChatClient />);
    await send(first);
    expect(text()).toContain("Humanoids drop it.");
    expect(status()).toBe(say("free.low"));
    await send(next);
    expect(asked(FREE)).toBe(2);
  });

  test("off, or turned off meanwhile: search answers and no notice shows", async () => {
    api({ free: stops("off", 404) });
    await render(<ChatClient />);
    await send(first);
    expect(text()).toContain("Dropped by humanoids.");
    expect(status()).toBeNull();
    expect(text()).toContain(say("help.search"));
  });

  test("closed, it stays closed after a reload; the limit is still known", async () => {
    api({ free: stops("visitor_day") });
    await render(<ChatClient />);
    await send(first);
    await click(say("note.close"));
    expect(status()).toBeNull();
    expect(document.activeElement).toBe(box());
    await reopen(<ChatClient />);
    expect(status()).toBeNull();
    expect(text()).toContain(say("help.search"));
    await send(next);
    expect(asked(FREE)).toBe(1);
  });
});

test.each([
  ["en", "Groq", "groq", "gsk_secretsecretsecretsecret", "Groq accepted the key."],
  ["es", "Groq", "groq", "gsk_secretsecretsecretsecret", "Groq aceptó la clave."],
  ["en", "Ollama", "ollama", "", "Ollama answered and has qwen3:4b."],
  ["es", "Ollama", "ollama", "", "La conexión con Ollama funciona."],
])("a passed test in %s says what %s confirmed: a key only when there is one", async (lang, name, kind, key, line) => {
  const spanish = lang === "es";
  sessionStorage.setItem(PROVIDERS, JSON.stringify([{ kind, model: "qwen3:4b", key }]));
  api();
  const send = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: [{ id: "qwen3:4b" }] }));
  vi.stubGlobal("fetch", send);
  await render(<ChatKeys names={[]} state="off" mode="provider" spanish={spanish} onFree={() => {}} onSearch={() => {}} onUse={() => {}} />);
  await click(aiText(spanish, "key.manage"));
  await click(`${spanish ? "Probar" : "Test"} ${name}`);
  expect(text()).toContain(line);
  if (!key) expect(text()).not.toMatch(/accepted the key|aceptó la clave/);
  const asked = send.mock.calls.at(-1)!;
  expect(new Headers(asked[1]?.headers).get("authorization")).toBe(key ? `Bearer ${key}` : null);
});

test("before the site says whether free AI is on, the Spanish line calls it by the name used everywhere else", async () => {
  vi.spyOn(navigator, "language", "get").mockReturnValue("es-PR");
  api({ names: null });
  await render(<ChatClient />);
  expect(text()).toContain("Si la IA gratis está activa, puede enviar tu chat y el contexto adjunto a su proveedor.");
  expect(text()).not.toContain("IA gratuita");
});

test("the busy notice belongs to its own answer", async () => {
  let busy = true;
  api({ free: () => (busy ? stops("busy") : says("Humanoids drop it."))() });
  await render(<ChatClient />);
  await send();
  expect(status()).toBe(aiText(false, "note.busy"));
  busy = false;
  await send("Where does Silk Cloth drop?");
  expect(status()).toBeNull();
});

test("a limit ends by itself and free AI answers again", async () => {
  api();
  sessionStorage.setItem("everloot.free.limit.v1", JSON.stringify({ reason: "visitor_minute", retryAt: Date.now() + 2000 }));
  await render(<ChatClient />);
  expect(status()).toBe(aiText(false, "note.minute"));
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(status()).toBeNull();
  }, { timeout: 10_000 });
  await send();
  expect(asked(FREE)).toBe(1);
}, 20_000);

describe("a key", () => {
  test.each(LANGUAGES)("typed in the question box is sent nowhere and saved nowhere (%s)", async (_, spanish) => {
    vi.spyOn(navigator, "language", "get").mockReturnValue(spanish ? "es-PR" : "en-US");
    api();
    ownKey();
    await render(<ChatClient />);
    const before = calls.length;
    const typed = "sk-ant-api03-typedtypedtyped9876";
    await send(spanish ? `¿Puedes usar esta clave? ${typed}` : `use ${typed}`);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(aiText(spanish, "err.inchat"));
    expect(calls).toHaveLength(before);
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href])).not.toContain(typed);
    await click(aiText(spanish, "note.btn"));
    expect(openDialog()).toBeTruthy();
  });

  test("of the player's reaches their provider's header and nothing else, even when the provider repeats it", async () => {
    const log = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    api({ own: () => Response.json({ error: { message: `No auth for ${KEY}` } }, { status: 401 }) });
    ownKey();
    await render(<ChatClient />);
    await send();
    const alert = container.querySelector('[role="alert"]')!.textContent!;
    expect(alert).toContain(aiText(false, "err.401", { provider: "OpenRouter" }));
    expect(alert).toContain("No auth for [key]");
    expect(text()).not.toContain(KEY);
    for (const c of calls) {
      const said = JSON.stringify([c.url, c.init?.body ?? null, Object.fromEntries(new Headers(c.init?.headers))]);
      if (c.url.startsWith("https://openrouter.ai/")) expect(JSON.stringify([c.url, c.init?.body ?? null])).not.toContain(KEY);
      else expect(said).not.toContain(KEY);
    }
    expect(JSON.stringify({ ...localStorage })).not.toContain(KEY);
    expect(window.location.href).not.toContain(KEY);
    for (const spy of log) expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);
  });
});

describe("the player's own AI fails", () => {
  test("a refused key is said, never answered by another, and not offered as it is again", async () => {
    api({ own: () => Response.json({ error: { message: "User not found." } }, { status: 401 }) });
    ownKey();
    await render(<ChatClient />);
    await send();
    expect(asked(FREE)).toBe(0);
    expect(text()).not.toContain("Dropped by humanoids.");
    expect(button("Retry")).toBeUndefined();
    await click(aiText(false, "key.manage"));
    expect(openDialog()).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem(PROVIDERS)!)[0].check.ok).toBe(false);
  });

  test.each([[402, "err.402"], [429, "err.429"], [503, "err.down"]] as const)("HTTP %s keeps the question, with Retry and search as the player's choice", async (code, id) => {
    let down = true;
    api({ own: () => (down ? Response.json({ error: { message: "No." } }, { status: code }) : says("Own key answer.")()) });
    ownKey();
    await render(<ChatClient />);
    await send();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(aiText(false, id, { provider: "OpenRouter" }));
    expect(asked(FREE)).toBe(0);
    expect(button("Use Everloot search")).toBeTruthy();
    down = false;
    await click("Retry");
    expect(text()).toContain("Own key answer.");
  });
});

describe("the player's own AI fails after Everloot found something", () => {
  const toolCall = () => new Response(`data: ${JSON.stringify({ model: "m", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_by_name", arguments: '{"name":"Linen Cloth"}' } }] } }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  test.each([[401, "err.401"], [402, "err.402"], [429, "err.429"]] as const)("HTTP %s keeps what was found and still says what to do", async (code, id) => {
    let first = true;
    api({ own: () => { if (first) { first = false; return toolCall(); } return Response.json({ error: { message: `No to ${KEY}` } }, { status: code }); } });
    ownKey();
    await render(<ChatClient />);
    await send();
    expect(asked(OWN)).toBe(2);
    expect(text()).toContain("What Everloot found");
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(aiText(false, id, { provider: "OpenRouter" }));
    // The provider's own words are in the alert only, not in the answer.
    expect(text().split("No to ")).toHaveLength(2);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("No to ");
    expect(text()).not.toContain(KEY);
    expect(JSON.parse(sessionStorage.getItem(PROVIDERS)!)[0].check?.ok).toBe(code === 401 ? false : undefined);
    await click(aiText(false, "key.manage"));
    expect(openDialog()).toBeTruthy();
  });
});

test("Settings stops saying a limit when it ends", async () => {
  api();
  writeFreeLimit({ reason: "visitor_minute", retryAt: Date.now() + 1500 });
  await render(<ChatKeys names={["Groq"]} />);
  const data = aiText(false, "free.data", { names: "Groq" });
  expect(text()).not.toContain(data);
  await vi.waitFor(async () => { await settle(); expect(text()).toContain(data); }, { timeout: 5000 });
});

describe("with the keyboard", () => {
  test("the dialog starts at its title and gives the focus back to what opened it", async () => {
    api({ free: stops("visitor_day") });
    await render(<ChatClient />);
    await click("Connect AI");
    expect(document.activeElement?.textContent).toBe(aiText(false, "panel.title"));
    await click("Close");
    expect(document.activeElement).toBe(button("Connect AI"));
    await send();
    await click("See AI options");
    // Escape closes a dialog by itself, which ends in the same close event.
    await act(async () => container.querySelector("dialog")!.close());
    expect(document.activeElement).toBe(button("See AI options"));
    await click("See AI options");
    await click(aiText(false, "free.search"));
    expect(openDialog()).toBeNull();
    expect(document.activeElement).toBe(box());
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="Model"]')!.value).toBe("search");
  });

  test("closing the key form goes back to its button", async () => {
    api();
    await render(<ChatKeys names={["Groq"]} />);
    await click("Add key");
    expect(document.activeElement).toBe(container.querySelector('select[aria-label="Provider"]'));
    await click(aiText(false, "key.hide"));
    expect(document.activeElement).toBe(button("Add key"));
  });

  test("Escape with the dialog open leaves the answer running", async () => {
    let end!: (r: Response) => void;
    api({ free: () => new Promise<Response>((r) => { end = r; }) });
    await render(<ChatClient />);
    await send();
    const escape = () => act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    container.querySelector("dialog")!.open = true;
    await escape();
    container.querySelector("dialog")!.open = false;
    expect(button("Stop")).toBeTruthy();
    await act(async () => end(await says("Humanoids drop it.")()));
    await settle();
    expect(text()).toContain("Humanoids drop it.");
  });
});
