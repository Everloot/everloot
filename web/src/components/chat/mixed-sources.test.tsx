import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { formatAnswerSources, type AnswerSources, type Evidence } from "@kb/answer-sources";
import { searchOnly } from "@/lib/chat/agent";
import { loadConversations, saveConversation, type ChatMessage } from "@/lib/chat/store";
import { AssistantMessage } from "./Message";

const fileSource = "https://everloot.app/database/download";
const currentPage = "https://everloot.app/database/npcs/800011";
const archiveSource = "https://warcraft.wiki.gg/wiki/Synthetic_Blacksmith";
const archivePage = "https://everloot.app/lore/synthetic-blacksmith";
const current: Evidence = {
  kind: "files", claim: "Villaeste blacksmith: level 11.",
  source: { title: "Game files, build 1.60.1.71346", url: fileSource },
  licence: "Game-file facts", asOf: null, url: currentPage,
};
const archive: Evidence = {
  kind: "lore", claim: "The Villaeste blacksmith was level 28.",
  source: { title: "The Villaeste blacksmith", url: archiveSource },
  licence: "CC BY-SA 4.0", asOf: "2023-11-13", url: archivePage,
};

async function message(question: string, evidence: Evidence[]): Promise<ChatMessage> {
  const answer: AnswerSources = { evidence, furtherReading: [], dataAsOf: null };
  const text = formatAnswerSources(answer, true);
  const reply = await searchOnly(question, async () => Response.json({ answer, text }));
  return { role: "assistant", at: "2026-12-21T09:20:00Z", ...reply };
}

function lists(m: ChatMessage): Record<string, string[]> {
  const html = renderToStaticMarkup(<AssistantMessage m={m} />);
  return Object.fromEntries([...html.matchAll(/<ul aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/ul>/g)].map(([, heading, list]) => [
    heading, [...list!.matchAll(/href="([^"]+)"/g)].map(([, url]) => url),
  ]));
}

test.each([
  ["What level is the Villaeste blacksmith now?", "Sources", "Related sources", "Game files, unconfirmed"],
  ["¿Qué nivel tiene actualmente el herrero de Villaeste?", "Fuentes", "Fuentes relacionadas", "Archivos del juego, sin confirmar"],
])("%s separates current evidence from dated archive links", async (question, primary, related, uncertainty) => {
  const m = await message(question, [current, archive]);
  expect(m.text).toContain(uncertainty);
  expect(m.text).toMatch(/level 11[\s\S]*Warcraft Wiki 2023[\s\S]*level 28/);
  expect(lists(m)).toEqual({ [primary]: [currentPage, fileSource], [related]: [archivePage, archiveSource] });
});

test("a URL shared by file and archive evidence is listed once under supporting sources", async () => {
  const m = await message("What level is the Villaeste blacksmith now?", [current, { ...archive, source: { ...archive.source, url: fileSource } }]);
  expect(lists(m)).toEqual({ Sources: [currentPage, fileSource], "Related sources": [archivePage] });
});

test("historical-only lookup still cites the Wiki when the user asks about the archive itself", async () => {
  const m = await message("Who was the Villaeste blacksmith in the 2023 Warcraft Wiki?", [archive]);
  expect(lists(m)).toEqual({ Sources: [archivePage, archiveSource] });
});

test.each([
  "What is the current level of the Villaeste blacksmith in the 2023 Warcraft Wiki?",
  "¿Qué nivel tiene actualmente el herrero de Villaeste según Warcraft Wiki de 2023?",
])("%s keeps the Wiki among its sources when it is the subject of the question", async (question) => {
  const m = await message(question, [current, archive]);
  expect(lists(m)).toEqual({ Sources: [currentPage, archivePage, fileSource, archiveSource] });
});

test("a lookup without usable structured evidence still displays the original links", async () => {
  const question = "What level is the Villaeste blacksmith now?";
  const text = formatAnswerSources({ evidence: [current, archive], furtherReading: [], dataAsOf: null }, true);
  const reply = await searchOnly(question, async () => Response.json({ text, answer: { evidence: [current, null] } }));
  expect(reply.sourceGrouping).toBeUndefined();
  expect(lists({ role: "assistant", at: "", ...reply })).toEqual({ Sources: [currentPage, archivePage, fileSource, archiveSource] });
});

test("saved replies reload with their original link groups when present", async () => {
  const m: ChatMessage = {
    role: "assistant", at: "2026-12-21T09:20:00Z", model: null, steps: [],
    text: "Glint search found both entries.", sources: [fileSource, archiveSource], pages: [currentPage, archivePage],
  };
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
    removeItem: (key: string) => { memory.delete(key); },
  };
  saveConversation(storage, { id: "synthetic", title: "", updatedAt: m.at, messages: [m] });
  const reloaded = loadConversations(storage)[0]?.messages[0];
  expect(reloaded).toBeDefined();
  expect(lists(reloaded!)).toEqual({ Sources: [currentPage, archivePage, fileSource, archiveSource] });

  const grouped = await message("¿Qué nivel tiene actualmente el herrero de Villaeste?", [current, archive]);
  saveConversation(storage, { id: "synthetic", title: "", updatedAt: m.at, messages: [grouped] });
  const reloadedGrouped = loadConversations(storage)[0]?.messages[0];
  expect(reloadedGrouped?.sourceGrouping).toEqual(grouped.sourceGrouping);
  expect(lists(reloadedGrouped!)).toEqual({ Fuentes: [currentPage, fileSource], "Fuentes relacionadas": [archivePage, archiveSource] });
});
