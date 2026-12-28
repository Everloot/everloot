// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AccountShell } from "@/lib/account-shell-types";
import { loadConversations } from "@/lib/chat/store";
import { REPORT_BUG_EVENT } from "@/components/BugReport";
import ChatClient, { SUGGESTIONS } from "./ChatClient";
import ChatKeys from "./ChatKeys";
import { WELCOME } from "./ChatWelcome";
import { AssistantMessage } from "./Message";

const ME = "11111111-2222-4333-8444-555555555555";
const MAGE = "33333333-4444-4555-8666-777777777777";
const KEY = "sk-or-v1-secretsecretsecretsecret1234";
const PROVIDERS = "everloot.chat.providers.v1";
const HIT = "[item] Linen Cloth\nDropped by humanoids.\nMore: https://everloot.app/database/item/2589\nSource: https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)\n";
/** answer_sources' text for the same item, as the no-key search reads it. */
const EVIDENCE = "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Dropped by humanoids.\n  Source: https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)\n  More: https://everloot.app/database/item/2589\nCredit observed facts as \"Everloot\"; keep each lore source with its text.";

const shell: AccountShell = {
  userId: ME, name: "Jaina#1234", handle: "jaina", displayName: "Jaina", status: null, publicProfile: false,
  characters: [{ id: MAGE, name: "Jaina", classSlug: "mage", realm: null }], mainCharacterId: MAGE, activeCharacterId: MAGE,
};

function sse(events: unknown[]): Response {
  const raw = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(new TextEncoder().encode(raw), { status: 200, headers: { "content-type": "text/event-stream" } });
}

type Call = { url: string; init?: RequestInit };
/** OpenRouter's public model list: two of the catalogue's, one new cheap model, and one too dear to list. */
const ROUTER_MODELS = [
  { id: "deepseek/deepseek-v4.1-flash", pricing: { prompt: "0.00000003", completion: "0.0000004" }, supported_parameters: ["tools"] },
  { id: "qwen/qwen3.7-flash", pricing: { prompt: "0.00000003", completion: "0.00000013" }, supported_parameters: ["tools"] },
  { id: "newlab/cheap-1", name: "NewLab: Cheap 1", pricing: { prompt: "0.0000001", completion: "0.0000002" }, supported_parameters: ["tools"] },
  { id: "dear/model", name: "Dear", pricing: { prompt: "0.00001", completion: "0.00003" }, supported_parameters: ["tools"] },
];
/** The requests other than OpenRouter's public model list, which carries no key. */
const beyondList = () => calls.filter((c) => !c.url.startsWith("https://openrouter.ai/api/v1/models"));
let calls: Call[];
let modelTurns: number;

/** This site and OpenRouter, mocked. The model looks Linen Cloth up once, then answers. */
function api({ signed = true, free = [] }: { signed?: boolean; free?: string[] } = {}) {
  calls = [];
  modelTurns = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "/api/auth/me") return Response.json({ user: signed ? { id: ME, name: "Jaina#1234" } : null });
    if (url === "/api/me/shell") return signed ? Response.json(shell) : Response.json({ error: "Sign in first." }, { status: 401 });
    if (url === "/api/chat/free/names") return Response.json({ names: free });
    if (url.startsWith("/api/chat/dungeon?")) return new Response(null, { status: 404 });
    if (url.startsWith("/schema/mcp/")) return Response.json({ title: "T", inputSchema: { type: "object", properties: {} } });
    if (url.startsWith("/api/tools/answer_sources")) return Response.json({ text: EVIDENCE });
    if (url.startsWith("/api/tools/")) return Response.json({ text: HIT });
    if (url === "https://openrouter.ai/api/v1/key") return Response.json({ data: {} });
    if (url === "https://openrouter.ai/api/v1/models") return Response.json({ data: ROUTER_MODELS });
    if (url === "https://openrouter.ai/api/v1/chat/completions") {
      return modelTurns++ === 0
        ? sse([{ model: "deepseek/deepseek-v4.1-flash", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_by_name", arguments: "{\"name\":\"Linen Cloth\"}" } }] } }] }])
        : sse([{ choices: [{ delta: { content: "Humanoids drop it." } }] }]);
    }
    throw new Error(`Unexpected request ${url}`);
  }));
}

/** Every request that carries the key anywhere (URL, headers or body) goes to the provider, never to Everloot. */
function keyOnlyToProvider() {
  const carrying = calls.filter((c) => `${c.url} ${JSON.stringify(c.init?.headers ?? {})} ${String(c.init?.body ?? "")}`.includes(KEY));
  for (const c of carrying) expect(new URL(c.url).host).toBe("openrouter.ai");
  for (const c of calls.filter((c) => c.url.startsWith("/"))) expect(JSON.stringify(c)).not.toContain(KEY);
  return carrying.length;
}

let container: HTMLDivElement;
let root: Root;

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
  vi.unstubAllGlobals();
});

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const render = async (ui: ReactNode) => { await act(async () => root.render(ui)); await settle(); };
const text = () => container.textContent ?? "";
const button = (label: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label || b.getAttribute("aria-label") === label);
const click = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => (el as HTMLElement).click()); await settle(); };
const textarea = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your question"], textarea[aria-label="Tu pregunta"], textarea[aria-label="Votre question"]')!;
const saveKey = () => localStorage.setItem(PROVIDERS, JSON.stringify([{ kind: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }]));

function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(el) as object;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

describe("the chat page", () => {
  test("its bottom row opens the bug report through the shared illustrated button", async () => {
    api({ signed: false });
    await render(<ChatClient />);
    const report = button("Report a problem")!;
    expect(report.closest("footer")).not.toBeNull();
    expect(textarea().compareDocumentPosition(report) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(report.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(report.getAttribute("aria-haspopup")).toBe("dialog");
    const heard = vi.fn();
    window.addEventListener(REPORT_BUG_EVENT, heard);
    await click(report);
    window.removeEventListener(REPORT_BUG_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test("a guest can connect a key from Chat without losing the draft or sending the key on save", async () => {
    api({ signed: false });
    await render(<ChatClient profiles />);
    const dialog = container.querySelector("dialog")!;
    expect(dialog.open).toBe(false);
    expect(text()).toContain("Everloot Free");
    await act(async () => setValue(textarea(), "Where does Linen Cloth drop?"));
    await click(button("Connect AI"));
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('a[href="/docs/mcp/clients"]')?.getAttribute("target")).toBe("_blank");
    await click(button("Add key"));
    const key = dialog.querySelector<HTMLInputElement>('input[name="key"]')!;
    key.value = KEY;
    await act(async () => key.form!.requestSubmit());
    await settle();
    expect(dialog.open).toBe(false);
    expect(textarea().value).toBe("Where does Linen Cloth drop?");
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="Model"]')?.selectedOptions[0]?.textContent).toBe("DeepSeek V4.1 Flash");
    expect(localStorage.getItem(PROVIDERS)).toBeNull();
    expect(sessionStorage.getItem(PROVIDERS)).toContain(KEY);
    expect(keyOnlyToProvider()).toBe(0);
  });

  test("the mode picker switches to search and updates the disclosure", async () => {
    api({ signed: false, free: ["Groq"] });
    await render(<ChatClient />);
    const picker = container.querySelector<HTMLSelectElement>('select[aria-label="Model"]')!;
    expect(picker.selectedOptions[0].textContent).toBe("Everloot Free");
    expect(text()).toContain("send your chat and attached context to Groq");
    await act(async () => setValue(picker, "search"));
    expect(picker.selectedOptions[0].textContent).toBe("Search only");
    expect(text()).toContain("Sourced game data · No AI provider");
  });

  test("a configured model is named by the collapsed chip", async () => {
    api();
    saveKey();
    await render(<ChatClient />);
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="Model"]')?.selectedOptions[0]?.textContent).toBe("DeepSeek V4.1 Flash");
    expect(button("Manage AI")).toBeTruthy();
  });

  test.each([false, true])("desktop rail defaults to history presence: %s", async (history) => {
    api();
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    if (history) localStorage.setItem("everloot.chat.conversations.v1", JSON.stringify([{
      id: "saved-chat", title: "Saved question", updatedAt: new Date().toISOString(),
      messages: [{ role: "user", text: "Saved question", at: new Date().toISOString(), model: null, sources: [], steps: [] }],
    }]));
    await render(<ChatClient />);
    expect(button("Chats")?.getAttribute("aria-expanded")).toBe(String(history));
    expect(container.querySelector('nav[aria-label="Conversations"]') !== null).toBe(history);
    await click(button("Chats"));
    expect(button("Chats")?.getAttribute("aria-expanded")).toBe(String(!history));
  });

  test("Escape closes desktop conversations and returns focus to Chats", async () => {
    api();
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    await render(<ChatClient />);
    await click(button("Chats"));
    const rail = container.querySelector('nav[aria-label="Conversations"]')!;
    expect(document.activeElement).toBe(rail);
    await act(async () => rail.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(container.querySelector('nav[aria-label="Conversations"]')).toBeNull();
    expect(document.activeElement).toBe(button("Chats"));
  });

  test("moves old browser-wide credentials into this tab before using them", async () => {
    api();
    saveKey();
    await render(<ChatClient />);
    expect(localStorage.getItem(PROVIDERS)).toBeNull();
    expect(sessionStorage.getItem(PROVIDERS)).toContain(KEY);
    expect(text()).toContain("Keys last only in this tab.");
  });
  test("no key, signed in: free search, key setup and four suggestions are available", async () => {
    api();
    await render(<ChatClient profiles />);
    expect(container.querySelectorAll("textarea")).toHaveLength(1);
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(button("Connect AI")?.getAttribute("aria-haspopup")).toBe("dialog");
    expect(text()).toContain("Sourced game data · No AI provider");
    expect(container.querySelector('select[aria-label="Model"]')).toBeNull();
    for (const { label } of WELCOME) expect(button(label)).toBeTruthy();
    expect(SUGGESTIONS).toHaveLength(4);
  });


  test("?q= without a key waits in the box with the character as a chip, and nothing is sent", async () => {
    api();
    window.history.replaceState(null, "", `/chat?q=${encodeURIComponent("Best spec?")}&character=${MAGE}`);
    await render(<ChatClient profiles />);
    expect(textarea().value).toBe("Best spec?");
    expect(text()).toContain("Jaina · Mage");
    expect(calls.some((c) => c.url.startsWith("https://") || c.url.startsWith("/api/tools/"))).toBe(false);
    expect(window.location.search).toBe("");
  });

  test("?q= with a key sends at once with the character's context; the answer is labelled From Everloot; the key goes only to the provider", async () => {
    api();
    saveKey();
    window.history.replaceState(null, "", `/chat?q=${encodeURIComponent("Where does Linen Cloth drop?")}&character=${MAGE}`);
    await render(<ChatClient profiles />);
    const turns = calls.filter((c) => c.url === "https://openrouter.ai/api/v1/chat/completions");
    expect(turns).toHaveLength(2);
    const first = JSON.parse(String(turns[0].init!.body)) as { messages: { role: string; content: string }[] };
    expect(first.messages[0].content).toContain("Everloot's data comes first");
    expect(first.messages.at(-1)!.content).toBe("Where does Linen Cloth drop?\n\nI'm playing Jaina, a Mage.");
    expect(calls.map((c) => c.url)).toContain("/api/tools/get_by_name?name=Linen+Cloth");
    expect(text()).toContain("Humanoids drop it.");
    expect(text()).toContain("From Everloot");
    expect(container.querySelector('a[href="https://everloot.app/database/item/2589"]')?.textContent).toBe("Item /database/item/2589");
    expect(text()).not.toContain("CC-BY-SA");
    expect(container.querySelector('select[aria-label="Model"]')).not.toBeNull();
    expect(keyOnlyToProvider()).toBe(2);
    expect(textarea().value).toBe("");
  });

  test("conversations: listed in the rail, a new chat starts empty, an old one reopens, and delete removes it", async () => {
    api();
    saveKey();
    await render(<ChatClient profiles />);
    await act(async () => setValue(textarea(), "Where does Linen Cloth drop?"));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    expect(text()).toContain("Humanoids drop it.");
    keyOnlyToProvider();

    await click(button("Chats"));
    const rail = () => container.querySelector('nav[aria-label="Conversations"]')!;
    expect(rail()).not.toBeNull();
    expect(Array.from(rail().querySelectorAll("li button")).map((b) => b.textContent)).toContain("Where does Linen Cloth drop?");

    await click(Array.from(rail().querySelectorAll("button")).find((b) => b.textContent === "New chat"));
    expect(button("Deadmines entrance")).toBeTruthy();
    expect(text()).not.toContain("Humanoids drop it.");

    await click(Array.from(rail().querySelectorAll("li button")).find((b) => b.textContent === "Where does Linen Cloth drop?"));
    expect(text()).toContain("Humanoids drop it.");

    await click(button("Delete Where does Linen Cloth drop?"));
    expect(rail().querySelectorAll("li")).toHaveLength(0);
    expect(localStorage.getItem("everloot.chat.conversations.v1")).toBeNull();
  });

  test("a dungeon entrance answer shows its map pin and keeps follow-ups scoped to that dungeon", async () => {
    api({ signed: false });
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const href = String(input);
      if (!href.startsWith("/api/chat/dungeon?")) return fallback(input, init);
      const params = new URL(href, "https://everloot.app").searchParams;
      const topic = params.get("topic");
      return Response.json({
        text: topic === "visit" ? "**Westfall 38.2, 77.5** · [Open map pin](/map?zone=1436&x=38.2&y=77.5)" : "Recorded Deadmines quests",
        model: null, sources: [], pages: ["https://everloot.app/database/instances/36-deadmines"],
        steps: [{ tool: "dungeon_guide", input: `${topic}:Deadmines`, chars: 40 }],
      });
    });
    await render(<ChatClient />);
    await click(button("Deadmines entrance"));
    expect(container.querySelector('a[href="/map?zone=1436&x=38.2&y=77.5"]')).not.toBeNull();
    expect(text()).toContain("From Everloot");
    await click(button("Dungeon quests"));
    expect(text()).toContain("Quests in Deadmines");
    expect(text()).toContain("Recorded Deadmines quests");
    expect(calls.some((c) => c.url.startsWith("/api/tools/answer_sources"))).toBe(false);
  });

  test("without a key, Send shows Everloot's search results, labelled and without the raw Source lines", async () => {
    api({ signed: false });
    await render(<ChatClient profiles />);
    await click(button("Deadmines entrance"));
    expect(calls.map((c) => c.url)).toContain("/api/tools/answer_sources?question=Where+is+the+Deadmines+entrance%3F&limit=3");
    expect(text()).toContain("Dropped by humanoids.");
    expect(text()).toContain("From Everloot");
    expect(text()).toContain("Everloot search");
    expect(text()).not.toMatch(/Source: |More: /);
    expect(text()).not.toContain("Credit observed facts as");
  });

  test.each([
    ["¿Qué nivel tiene el herrero de Villaeste según los archivos del juego?", "Fuentes", "Fuentes relacionadas", "es"],
    ["Quel est le niveau actuel de Tallowfang ?", "Sources", "Sources connexes", "fr"],
  ])("Send groups and saves a current lookup's sources for %s", async (question, primary, related, language) => {
    api({ signed: false });
    const site = fetch;
    const current = "https://everloot.app/database/npcs/800011";
    const archive = "https://everloot.app/lore/synthetic-blacksmith";
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (!input.startsWith("/api/tools/answer_sources")) return site(input, init);
      return Response.json({
        text: [
          "- [game files, found in game files and unconfirmed] Herrero de Villaeste: nivel 11.",
          `  Source: ${current}`,
          "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] The Villaeste blacksmith was level 28.",
          `  Source: ${archive}`,
        ].join("\n"),
        answer: { evidence: [{ kind: "files", source: { url: current } }, { kind: "lore", source: { url: archive } }] },
      });
    }));
    await render(<ChatClient />);
    await act(async () => setValue(textarea(), question));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    expect(container.querySelector(`ul[aria-label="${primary}"] a`)?.getAttribute("href")).toBe(current);
    expect(container.querySelector(`ul[aria-label="${related}"] a`)?.getAttribute("href")).toBe(archive);
    expect(loadConversations(localStorage)[0]?.messages.at(-1)?.sourceGrouping).toEqual({ related: [archive], language });
  });

  test("Space fills the grey follow-up suggestion without sending or interrupting a draft", async () => {
    api({ signed: false });
    const site = fetch;
    const lookup = vi.fn(async () => Response.json({ text: [
      "answer_sources has no permitted evidence for the requested level. Subject matches are context only.",
      "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] The blacksmith was level 28.",
      "  Source: https://warcraft.wiki.gg/wiki/Synthetic_Blacksmith (CC BY-SA 4.0, as of 2023-11-13)",
    ].join("\n") }));
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => input.startsWith("/api/tools/answer_sources") ? lookup() : site(input, init)));
    await render(<ChatClient />);
    await act(async () => setValue(textarea(), "¿Qué nivel tiene actualmente el herrero de Villaeste?"));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    const suggestion = "¿Qué dice la Warcraft Wiki de 2023 sobre el herrero de Villaeste?";
    expect(textarea().value).toBe("");
    expect(textarea().getAttribute("aria-label")).toBe("Tu pregunta");
    expect(button("Enviar")?.disabled).toBe(true);
    expect(text()).toContain("Fuentes relacionadas");
    expect(textarea().placeholder).toBe(suggestion);
    expect(textarea().getAttribute("aria-keyshortcuts")).toContain("Space");
    const hint = textarea().getAttribute("aria-describedby");
    expect(document.getElementById(hint!)?.getAttribute("aria-label")).toBe(`Usar sugerencia: ${suggestion}`);
    const pressSpace = () => {
      const key = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
      textarea().dispatchEvent(key);
      return key;
    };
    await act(async () => setValue(textarea(), "Mi pregunta"));
    await act(async () => { expect(pressSpace().defaultPrevented).toBe(false); });
    expect(textarea().value).toBe("Mi pregunta");
    await act(async () => setValue(textarea(), ""));
    await act(async () => { expect(pressSpace().defaultPrevented).toBe(true); });
    expect(textarea().value).toBe(suggestion);
    expect(lookup).toHaveBeenCalledOnce();
    await act(async () => setValue(textarea(), ""));
    await click(button(`Usar sugerencia: ${suggestion}`));
    expect(textarea().value).toBe(suggestion);
    expect(lookup).toHaveBeenCalledOnce();
  });

  test("a restored mixed-language chat keeps the sources and controls in each question's language", async () => {
    api({ signed: false });
    const site = fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => input.startsWith("/api/tools/answer_sources")
      ? Response.json({ text: "- [curated] Lakeshire.\n  Source: https://example.test/source" }) : site(input, init)));
    await render(<ChatClient />);
    for (const q of ["¿Cómo vuelo a Lakeshire?", "How do I fly to Lakeshire?"]) {
      await act(async () => setValue(textarea(), q));
      await act(async () => textarea().form!.requestSubmit());
      await settle();
    }
    expect([...container.querySelectorAll('ul[aria-label="Fuentes"],ul[aria-label="Sources"]')].map((list) => list.getAttribute("aria-label"))).toEqual(["Fuentes", "Sources"]);
    expect(textarea().getAttribute("aria-label")).toBe("Your question");
    await render(<ChatClient key="reopen" />);
    await click(button("Chats"));
    await click(button("¿Cómo vuelo a Lakeshire?"));
    expect(text()).toContain("¿Cómo vuelo a Lakeshire?");
    expect(container.querySelector('ul[aria-label="Fuentes"] a')?.getAttribute("href")).toBe("https://example.test/source");
    expect(container.querySelector('ul[aria-label="Sources"] a')?.getAttribute("href")).toBe("https://example.test/source");
  });

  test("a Spanish browser starts with Spanish chat controls and key setup", async () => {
    api({ signed: false });
    const language = vi.spyOn(navigator, "language", "get").mockReturnValue("es-PR");
    try {
      await render(<ChatClient />);
      expect(text()).toContain("Pregunta sobre WoW: Forever");
      expect(container.querySelector('ul[aria-label="Sugerencias"]')).toBeTruthy();
      expect(textarea().getAttribute("aria-label")).toBe("Tu pregunta");
      await click(button("Conectar IA"));
      await click(button("Añadir clave"));
      expect(container.querySelector('select[aria-label="Proveedor"]')).toBeTruthy();
      expect(button("Guardar y usar clave")).toBeTruthy();
    } finally {
      language.mockRestore();
    }
  });

  test("a French browser shows French controls and Space fills a sourced follow-up", async () => {
    api({ signed: false });
    const site = fetch;
    const source = "https://warcraft.wiki.gg/wiki/Synthetic_Blacksmith";
    const lookup = vi.fn(async () => Response.json({ text: [
      "answer_sources has no permitted evidence for the requested level.",
      "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Tallowfang was level 28.",
      `  Source: ${source}`,
    ].join("\n") }));
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => input.startsWith("/api/tools/answer_sources") ? lookup() : site(input, init)));
    const language = vi.spyOn(navigator, "language", "get").mockReturnValue("fr-CA");
    try {
      await render(<ChatClient />);
      expect(text()).toContain("Pose une question sur WoW: Forever");
      expect(textarea().form?.lang).toBe("fr");
      expect(button("Vol vers Lakeshire")).toBeTruthy();
      await act(async () => setValue(textarea(), "Quel est le niveau actuel de Tallowfang ?"));
      await click(button("Envoyer"));
      expect(container.querySelector('ul[aria-label="Sources connexes"] a')?.getAttribute("href")).toBe(source);
      expect(text()).toContain("Warcraft Wiki 2023, peut différer dans WoW: Forever");
      expect(text()).not.toContain("D\u2019Everloot");
      const suggestion = "Que dit la Warcraft Wiki de 2023 sur Tallowfang ?";
      expect(button(`Utiliser la suggestion : ${suggestion}`)).toBeTruthy();
      await act(async () => textarea().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })));
      expect(textarea().value).toBe(suggestion);
      expect(lookup).toHaveBeenCalledTimes(1);
    } finally {
      language.mockRestore();
    }
  });

  test("the question box comes before suggestions and keeps focus and the next draft through send and stop", async () => {
    api({ signed: false });
    saveKey();
    const site = fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input) === "https://openrouter.ai/api/v1/chat/completions") {
        const signal = init!.signal!;
        signal.throwIfAborted();
        return new Promise<Response>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      }
      return site(input, init);
    }));
    await render(<ChatClient />);

    const box = textarea();
    const suggestions = container.querySelector('[aria-label="Suggestions"]')!;
    expect(box.compareDocumentPosition(suggestions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const key = async (name: string) => {
      await act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })));
      await settle();
    };
    await act(async () => { box.focus(); setValue(box, "How do I train first aid?"); });
    await key("Enter");
    expect(container.querySelector('[role="log"]')?.textContent).toContain("How do I train first aid?");
    expect(container.querySelector('[aria-label="Suggestions"]')).toBeNull();
    expect(button("Stop")).toBeTruthy();
    expect(container.querySelectorAll('textarea[aria-label="Your question"]')).toHaveLength(1);
    expect(textarea()).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("");

    await act(async () => setValue(box, "Where do I buy bandages?"));
    await key("Escape");
    expect(button("Stop")).toBeUndefined();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Stopped.");
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("Where do I buy bandages?");
    expect(button("Send")?.disabled).toBe(false);

    await act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "O", ctrlKey: true, shiftKey: true, bubbles: true })));
    expect(container.querySelector('[aria-label="Suggestions"]')).not.toBeNull();
    expect(textarea()).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("");
  });

  test("an answer the tools did not back is labelled From the model", async () => {
    await render(<AssistantMessage m={{ role: "assistant", text: "Tailors make it.", at: "", model: "m", sources: [], pages: [], steps: [] }} />);
    expect(text()).toContain("From the model");
    expect(text()).not.toContain("From Everloot");
  });

  test("stopping a search lets the next turn finish even when the old request responds late", async () => {
    api({ signed: false });
    const site = fetch;
    let release: (reply: Response) => void = () => {};
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith("/api/tools/answer_sources") && input.includes("Hogger")) {
        signal = init?.signal;
        return new Promise<Response>((resolve) => { release = resolve; });
      }
      return site(input, init);
    }));
    await render(<ChatClient />);
    await act(async () => setValue(textarea(), "Where is Hogger?"));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Checking Everloot sources…");
    expect(text()).not.toContain("answer_sources");
    await click(button("Stop"));
    expect(signal?.aborted).toBe(true);
    expect(button("Stop")).toBeUndefined();

    await act(async () => setValue(textarea(), "What does Leeroy Jenkins do?"));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    expect(text()).toContain("Dropped by humanoids.");
    await act(async () => release(Response.json({ text: EVIDENCE.replace("Dropped by humanoids.", "Late answer.") })));
    await settle();
    expect(text()).not.toContain("Late answer.");
    expect(text()).not.toContain("Stopped.");
  });

  test("a provider failure offers a one-turn Everloot search and keeps the selected model", async () => {
    api({ signed: false });
    saveKey();
    const site = fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (input === "https://openrouter.ai/api/v1/chat/completions") return new Response(null, { status: 429 });
      return site(input, init);
    }));
    await render(<ChatClient />);
    const model = () => container.querySelector<HTMLSelectElement>('select[aria-label="Model"]')?.value;
    const selected = model();
    await act(async () => setValue(textarea(), "What does Leeroy Jenkins do?"));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    await click(button("Use Everloot search"));
    expect(model()).toBe(selected);
    expect(text()).toContain("Dropped by humanoids.");
    expect(text().split("What does Leeroy Jenkins do?").length - 1).toBe(1);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  test("a follow-up on an earlier talent plan uses that plan's level", async () => {
    api({ signed: false });
    await render(<ChatClient />);
    for (const level of [40, 30]) {
      await act(async () => setValue(textarea(), `Plan a level ${level} Fury warrior`));
      await act(async () => textarea().form!.requestSubmit());
      await vi.waitFor(async () => {
        await settle();
        expect(text()).toContain(`Level ${level} Fury Warrior · Dual-wield`);
      });
    }
    const firstPlan = container.querySelector('[aria-label="Talent plan follow-ups"]');
    await click(firstPlan?.querySelector("button") ?? undefined);
    await vi.waitFor(async () => {
      await settle();
      expect(text()).toContain("Level 40 Fury Warrior · Two-handed");
    });
    expect(text()).not.toContain("Level 30 Fury Warrior · Two-handed");
  });

  test("while the answer is pending a still skeleton shows; a failed turn offers Retry, which sends the same question once more", async () => {
    api();
    saveKey();
    const site = fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
    let release: () => void = () => {};
    let failed = false;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input) === "https://openrouter.ai/api/v1/chat/completions" && !failed) {
        failed = true;
        calls.push({ url: String(input), init });
        await new Promise<void>((r) => { release = r; });
        return Response.json({ error: { message: "Rate limited" } }, { status: 429 });
      }
      return site(input, init);
    }));
    await render(<ChatClient profiles />);
    await act(async () => setValue(textarea(), "Where does Linen Cloth drop?"));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    expect(container.querySelector("[data-answer-pending]")).not.toBeNull();
    expect(text()).toContain("Answering…");
    expect(button("Retry")).toBeUndefined();

    await act(async () => release());
    await settle();
    expect(container.querySelector("[data-answer-pending]")).toBeNull();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    await click(button("Retry"));
    expect(text()).toContain("Humanoids drop it.");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(button("Retry")).toBeUndefined();
    // The question is asked once in the conversation, not once per try.
    expect(text().split("Where does Linen Cloth drop?").length - 1).toBe(1);
  });

  test("Ctrl+Shift+O starts a new chat", async () => {
    api();
    saveKey();
    await render(<ChatClient profiles />);
    await act(async () => setValue(textarea(), "Where does Linen Cloth drop?"));
    await act(async () => textarea().form!.requestSubmit());
    await settle();
    expect(text()).toContain("Humanoids drop it.");
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "O", ctrlKey: true, shiftKey: true })); });
    await settle();
    expect(container.querySelector('[role="log"]')).toBeNull();
    expect(button("Deadmines entrance")).toBeTruthy();
  });
});

describe("the Chat keys section", () => {
  const card = (name: string) => Array.from(container.querySelectorAll("section")).find((s) => s.querySelector("h4")?.textContent?.startsWith(name))!;
  const inCard = (name: string, label: string) =>
    Array.from(card(name).querySelectorAll("button")).find((b) => b.textContent === label || b.getAttribute("aria-label") === label);
  const saved = () => JSON.parse(sessionStorage.getItem(PROVIDERS) ?? "null");
  const chooseProvider = async (kind: string) => {
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Provider"]')!;
    await act(async () => setValue(select, kind));
    await settle();
  };

  test("starts with free AI and the own key, and only opens the chosen provider when setting up a key", async () => {
    api();
    await render(<ChatKeys names={["Groq"]} />);
    expect(Array.from(container.querySelectorAll('ul[aria-label="Choose your AI"] h3'), (h) => h.textContent)).toEqual(["Use Everloot free", "Bring your key"]);
    expect(container.querySelector('a[href="/chat?mode=free"]')?.textContent).toBe("Open chat");
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(calls).toHaveLength(0);
    await click(button("Add key"));
    expect(card("OpenRouter").querySelector("a")?.getAttribute("href")).toBe("https://openrouter.ai/keys");
    expect(card("OpenRouter").querySelector("a")?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(container.querySelector('input[name="key"]')?.getAttribute("type")).toBe("password");
    await chooseProvider("anthropic");
    expect(card("OpenRouter")).toBeUndefined();
    expect(card("Anthropic").querySelector("a")?.getAttribute("href")).toBe("https://console.anthropic.com/settings/keys");
  });

  test("a key is added in its card, kept in this tab only, shown masked, tested with its provider alone and removable", async () => {
    api();
    await render(<ChatKeys names={[]} />);
    await click(button("Add key"));
    const key = card("OpenRouter").querySelector<HTMLInputElement>('input[name="key"]')!;
    expect(key.type).toBe("password");
    expect(document.activeElement).toBe(container.querySelector('select[aria-label="Provider"]'));
    expect(document.getElementById(key.getAttribute("aria-describedby")!)?.textContent).toContain("openrouter.ai/keys");
    key.value = KEY;
    await act(async () => key.form!.requestSubmit());
    await settle();
    // Saving sends the key nowhere; the card reads OpenRouter's public model list, without it.
    expect(beyondList()).toHaveLength(0);
    expect(keyOnlyToProvider()).toBe(0);
    expect(saved()).toEqual([{ kind: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY }]);
    expect(container.innerHTML).not.toContain(KEY);
    expect(card("OpenRouter").textContent).toContain("Set, ending ••••1234");
    expect(card("OpenRouter").textContent).toContain("Default");
    expect(text()).toContain("OpenRouter saved in this tab.");

    await click(inCard("OpenRouter", "Test OpenRouter"));
    expect(beyondList().map((c) => c.url)).toEqual(["https://openrouter.ai/api/v1/key"]);
    expect(keyOnlyToProvider()).toBe(1);
    expect(text()).toContain("OpenRouter accepted the key.");
    expect(saved()[0].check.ok).toBe(true);

    // The model is chosen inside the card, from what OpenRouter serves now, without a price.
    const model = card("OpenRouter").querySelector<HTMLSelectElement>('select[aria-label="OpenRouter model"]')!;
    expect(Array.from(model.options).map((o) => o.textContent)).toEqual([
      "DeepSeek V4.1 Flash", "Qwen 3.7 Flash", "NewLab: Cheap 1", "Another model id…",
    ]);
    await act(async () => setValue(model, "qwen/qwen3.7-flash"));
    expect(saved()[0].model).toBe("qwen/qwen3.7-flash");

    await click(inCard("OpenRouter", "Remove OpenRouter"));
    expect(saved()).toBeNull();
    // The card is back in its first state, and the keyboard is on its button.
    expect(card("OpenRouter")).toBeUndefined();
    expect(text()).toContain("OpenRouter removed from this tab.");
    expect(document.activeElement).toBe(button("Add key"));
  });

  test("a key that fails its test says Refused last time, until a new key replaces it", async () => {
    api();
    saveKey();
    const ok = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) =>
      String(input) === "https://openrouter.ai/api/v1/key" ? Response.json({ error: { message: "No auth credentials found" } }, { status: 401 }) : ok(input, init)));
    await render(<ChatKeys names={[]} />);
    await click(button("Manage keys"));
    await click(inCard("OpenRouter", "Test OpenRouter"));
    expect(card("OpenRouter").textContent).toContain("Refused last time");
    expect(saved()[0].check.ok).toBe(false);
    await click(inCard("OpenRouter", "Replace OpenRouter key"));
    const key = card("OpenRouter").querySelector<HTMLInputElement>('input[name="key"]')!;
    key.value = "sk-or-v1-anotheranotheranother5678";
    await act(async () => key.form!.requestSubmit());
    await settle();
    expect(card("OpenRouter").textContent).toContain("ending ••••5678");
    expect(card("OpenRouter").textContent).not.toContain("Refused last time");
    expect(saved()[0]).not.toHaveProperty("check");
  });

  test("a second provider does not take over Chat; the default is a separate, explicit choice", async () => {
    api();
    saveKey();
    await render(<ChatKeys names={[]} />);
    await click(button("Manage keys"));
    await chooseProvider("anthropic");
    const key = card("Anthropic").querySelector<HTMLInputElement>('input[name="key"]')!;
    key.value = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
    await act(async () => key.form!.requestSubmit());
    await settle();
    expect(saved().map((p: { kind: string }) => p.kind)).toEqual(["openrouter", "anthropic"]);
    const defaultProvider = container.querySelector<HTMLSelectElement>('select[aria-label="Default provider"]')!;
    expect(defaultProvider.value).toBe("openrouter");
    await act(async () => setValue(defaultProvider, "anthropic"));
    expect(saved()[0].kind).toBe("anthropic");
    expect(card("Anthropic").textContent).toContain("Default");
    expect(text()).toContain("Anthropic is the default key provider");
  });

  test("a bad paste is refused and nothing is stored", async () => {
    api();
    await render(<ChatKeys names={[]} />);
    await click(button("Add key"));
    const key = card("OpenRouter").querySelector<HTMLInputElement>('input[name="key"]')!;
    key.value = "hunter2";
    await act(async () => key.form!.requestSubmit());
    expect(text()).toContain("That does not look like a key from OpenRouter");
    expect(localStorage.getItem(PROVIDERS)).toBeNull();
    expect(beyondList()).toHaveLength(0);
  });

  test("Ollama needs no key: Set up offers the small recommended model first", async () => {
    api();
    await render(<ChatKeys names={[]} />);
    await click(button("Add key"));
    await chooseProvider("ollama");
    expect(card("Ollama").querySelector('input[name="key"]')).toBeNull();
    const picker = card("Ollama").querySelector<HTMLSelectElement>('select[name="model"]')!;
    expect(picker.value).toBe("qwen3:4b");
    await act(async () => picker.form!.requestSubmit());
    await settle();
    expect(saved()).toEqual([{ kind: "ollama", model: "qwen3:4b", key: "" }]);
    expect(card("Ollama").textContent).toContain("Set up, no key needed");
  });

  test("Ollama: Another model id takes any model the player pulled", async () => {
    api();
    await render(<ChatKeys names={[]} />);
    await click(button("Add key"));
    await chooseProvider("ollama");
    const picker = card("Ollama").querySelector<HTMLSelectElement>('select[name="model"]')!;
    await act(async () => { picker.value = picker.options[picker.options.length - 1].value; picker.dispatchEvent(new Event("change", { bubbles: true })); });
    const model = card("Ollama").querySelector<HTMLInputElement>('input[name="modelText"]')!;
    model.value = "qwen3:8b";
    await act(async () => model.form!.requestSubmit());
    await settle();
    expect(saved()).toEqual([{ kind: "ollama", model: "qwen3:8b", key: "" }]);
  });
});
