import { describe, expect, test, vi } from "vitest";
import { formatAnswerSources, type AnswerSources, type Evidence } from "@kb/answer-sources";
import { MY_BUILDS_LINE, MY_BUILDS_REFUSAL } from "../saved-builds";
import {
  ACCOUNT_TOOL, answer, answerFree, answerOrigin, evidenceLines, callTool, CHAT_TOOLS, FREE_BUDGET, FREE_FALLBACK, FREE_PROVIDER, FREE_TOOLS, loadTools, marketReply, MODEL_STOPPED, NO_RECORDED_ANSWER, NO_SOURCED_ANSWER, pagesIn, readOpenAiStream, searchOnly, signedIn,
  SMALL_TALK_REPLY, smallTalk, asksForRanking, RANKING_NOTE, sourceLink, sourcesIn, SYSTEM, testKey, TOOL_POLICY, UNSOURCED, type ChatProgress, type ToolDef,
} from "./agent";
import { FIXTURE_ANSWER, FIXTURE_STRUCTURED, FIXTURE_URL } from "./market-fixture";
import { chatProvider } from "./providers";

const HIT = "[lore_page/lore] Leeroy Jenkins\nLeeroy Jenkins is a valiant human paladin.\nSource: https://warcraft.wiki.gg/wiki/Leeroy_Jenkins (CC-BY-SA-4.0, retrieved 2023-11-13)\n";

/** A text/event-stream body split across reads at awkward places. */
function sse(events: unknown[], named = false): Response {
  const raw = events.map((e) => `${named ? `event: ${(e as { type: string }).type}\n` : ""}data: ${JSON.stringify(e)}\n\n`).join("") + ": keep-alive\n\ndata: [DONE]\n\n";
  const bytes = new TextEncoder().encode(raw);
  const body = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

/** answer_sources' text for the same page: a labelled piece, its Source and More lines, then the notes for AI clients. */
const EVIDENCE = [
  "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Leeroy Jenkins is a valiant human paladin.",
  "  Source: https://warcraft.wiki.gg/wiki/Leeroy_Jenkins (CC-BY-SA-4.0, retrieved 2023-11-13)",
  "  More: https://everloot.app/lore/1-leeroy-jenkins",
  "Further reading (links only, nothing fetched): Wowhead https://example.test",
  'Credit observed facts as "Everloot"; keep each lore source with its text.',
].join("\n");

/** This site's /api/tools endpoint, answering answer_sources with EVIDENCE and every other lookup with HIT. */
function site(calls: string[]) {
  return vi.fn(async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify({ text: url.startsWith("/api/tools/answer_sources") ? EVIDENCE : HIT }), { status: 200 });
  }) as unknown as typeof fetch;
}

const TOOLS: ToolDef[] = [{ name: "search_knowledge", description: "Search", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } }];
const EVIDENCE_TOOL: ToolDef = { name: "answer_sources", description: "Find labelled evidence", inputSchema: { type: "object" } };

const FLIGHT_EVIDENCE = [
  "- [game files, found in game files and unconfirmed] There is no Horde flight path in Blasted Lands. The closest is Stonard in Swamp of Sorrows.",
  "  Source: https://everloot.app/database/download (game files, build 1.60.1.71346, as of 2026-12-11)",
  "  More: https://everloot.app/map?zone=1435",
].join("\n");
const OBSERVATIONS_DATE = "Data as of 2026-12-19 06:41 UTC.";

test("public current-world evidence is read before the provider and gets the turn straight to a sourced answer", async () => {
  const events: string[] = [];
  const question = "blasted lands horde flight path";
  const site = vi.fn(async (url: string) => {
    events.push(url);
    return Response.json({ text: `${FLIGHT_EVIDENCE}\n${OBSERVATIONS_DATE}`, answer: { evidence: [{ kind: "files" }] } });
  });
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    events.push("provider");
    const body = JSON.parse(String(init.body));
    expect(body.messages.at(-1).content).toContain("Stonard in Swamp of Sorrows");
    expect(body.messages.at(-1).content).toContain("as of 2026-12-11");
    expect(body.messages.at(-1).content).not.toContain(OBSERVATIONS_DATE);
    expect(body.tools ?? []).toEqual([]);
    return sse([{ choices: [{ delta: { content: "The game files point to Stonard in Swamp of Sorrows." } }] }]);
  });
  const reply = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL, ...TOOLS], send: send as never, site: site as never }, question);
  expect(events).toEqual(["/api/tools/answer_sources?question=blasted+lands+horde+flight+path&limit=3", "provider"]);
  expect(reply.text).toBe("**Game files, unconfirmed.**\n\nThe game files point to Stonard in Swamp of Sorrows.");
  expect(reply.pages).toEqual(["https://everloot.app/map?zone=1435"]);
});

test("an answer that includes player observations keeps the corpus date", async () => {
  const question = "Where is Stonard?";
  const text = `${FLIGHT_EVIDENCE}\n- [observed in play, 3 installs] A scout was seen in Stonard.\n${OBSERVATIONS_DATE}`;
  const site = vi.fn<typeof fetch>(async () => Response.json({ text, answer: { evidence: [{ kind: "files" }, { kind: "observed" }] } }));
  const send = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.messages.at(-1).content).toContain(OBSERVATIONS_DATE);
    return sse([{ choices: [{ delta: { content: "Stonard is in the Swamp of Sorrows." } }] }]);
  });
  const reply = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);
  expect(reply.text).toBe("Stonard is in the Swamp of Sorrows.");
  expect(send).toHaveBeenCalledTimes(1);
});

test.each([
  { name: "complete evidence", provider: "openrouter", model: "nvidia/nemotron-3.5-lightning:free", complete: true, direct: true },
  { name: "incomplete evidence", provider: "openrouter", model: "nvidia/nemotron-3.5-lightning:free", complete: false, direct: false },
  { name: "attached context", provider: "openrouter", model: "nvidia/nemotron-3.5-lightning:free", complete: true, attached: true, direct: false },
  { name: "another model", provider: "openrouter", model: "openai/gpt-oss-120b", complete: true, direct: false },
  { name: "another provider", provider: "ollama", model: "nvidia/nemotron-3.5-lightning:free", complete: true, direct: false },
])("uses direct writing only for checked Nemotron replies ($name)", async ({ provider, model, complete, attached, direct }) => {
  const typed = "Which Horde flight point is closest to Blasted Lands?";
  const question = attached ? `${typed}\n\nNote: I have yet to unlock Stonard.` : typed;
  const message = "answer_sources has no permitted evidence for the requested flight destination. Subject matches are context only.";
  const result = complete ? { text: FLIGHT_EVIDENCE, answer: { evidence: [{ kind: "files" }] } }
    : { text: message, answer: { evidence: [], unavailable: { predicate: "flight destination", message } } };
  const site = vi.fn<typeof fetch>(async () => Response.json(result));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: "The flight point is Stonard." }, finish_reason: "stop" }] }]));
  const reply = await answer({ question, evidenceQuestion: typed, history: [], provider: chatProvider(provider)!,
    model, key: "test", limits: FREE_BUDGET, tools: [EVIDENCE_TOOL], site, send });
  expect(send).toHaveBeenCalledOnce();
  const request = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
  expect(request.reasoning).toEqual(direct ? { enabled: false } : undefined);
  expect(request.max_tokens).toBe(FREE_BUDGET.maxTokens);
  expect(reply.model).toBe(model);
  if (direct) {
    expect(reply.text).toContain("Game files, unconfirmed");
    expect(reply.sources).toHaveLength(1);
  }
});

test("localizes the evidence tag before a model writes a checked Spanish answer", async () => {
  const question = "¿Cómo vuelo a Lakeshire?";
  const claim = "Lakeshire: punto de vuelo en Redridge Mountains para la Alianza. Puedes volar allí si ya desbloqueaste el punto de vuelo.";
  const tag = "[game files, found in game files and unconfirmed]";
  const source = "https://everloot.app/database/download (game files, build 1.60.1.71346, as of 2026-12-11)";
  const page = "https://everloot.app/map?zone=1433";
  const site = vi.fn<typeof fetch>(async () => Response.json({
    text: `- ${tag} ${claim}\n  Source: ${source}\n  More: ${page}`,
    answer: { evidence: [{ kind: "files", claim }] },
  }));
  const send = vi.fn<typeof fetch>(async (_url, init) => {
    const content = JSON.parse(String(init?.body)).messages.at(-1).content;
    expect.soft(content).toContain(`**Archivos del juego, sin confirmar:** ${claim}`);
    expect.soft(content).not.toContain(tag);
    expect.soft(content).toContain(source);
    expect.soft(content).toContain("No añadas un punto de partida");
    return sse([{ choices: [{ delta: { content: claim }, finish_reason: "stop" }] }]);
  });
  const reply = await answer({ question, evidenceQuestion: question, history: [{ role: "user", text: "Estoy en Stormwind." }], provider: chatProvider("openrouter")!,
    model: "nvidia/nemotron-3.5-lightning:free", key: "test", limits: FREE_BUDGET, tools: [EVIDENCE_TOOL], site, send });
  expect(reply).toMatchObject({ text: `**Archivos del juego, sin confirmar.**\n\n${claim}`, sources: [source], pages: [page] });
});

const destinationSource = "https://everloot.app/database/download";
const destinationPage = "https://everloot.app/map?zone=1433";
const spanishDestination = "Lakeshire: punto de vuelo en Redridge Mountains para la Alianza. Puedes volar allí si ya desbloqueaste el punto de vuelo.";
const spanishFlightQuestion = "¿Cómo vuelo a Lakeshire?";

function destinationFixture(claim: string, someWords?: true) {
  const data: AnswerSources = {
    evidence: [{ kind: "files", claim, source: { title: "Game files", url: destinationSource }, url: destinationPage,
      licence: "game files, build 12345", asOf: "2026-12-11" }],
    furtherReading: [], dataAsOf: null, someWords,
  };
  return vi.fn<typeof fetch>(async () => Response.json({ answer: data, text: formatAnswerSources(data, false) }));
}

test.each([
  ["How do I fly to Lakeshire?", "Lakeshire: destination flight master in Redridge Mountains, listed for Alliance. Use this point if unlocked.", "Game files, unconfirmed"],
  [spanishFlightQuestion, spanishDestination, "Archivos del juego, sin confirmar"],
  ["Comment prendre un vol pour Lakeshire ?", "Lakeshire : point de vol à Redridge Mountains pour l\u2019Alliance. Tu peux l\u2019utiliser si tu l\u2019as débloqué.", "Fichiers du jeu, non confirmé"],
])("answers a complete standalone flight lookup without losing its faction: %s", async (question, claim, label) => {
  const site = destinationFixture(claim);
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: "Lakeshire is in Redridge Mountains." }, finish_reason: "stop" }] }]));
  const onProgress = vi.fn<(progress: ChatProgress) => void>();
  const options = { question, history: [], tools: [EVIDENCE_TOOL], site, send, onProgress };
  const free = await answerFree(options, question);
  const keyed = await answer({ ...options, evidenceQuestion: question, provider: chatProvider("openrouter")!, model: "test-model", key: "test-key" });
  const search = await searchOnly(question, site);
  expect(free).toEqual(search);
  expect(keyed).toEqual(search);
  expect(search.text).toContain(`**${label}:** ${claim}`);
  expect(search).toMatchObject({ model: null, sources: [expect.stringContaining(destinationSource)], pages: [destinationPage] });
  expect(site).toHaveBeenCalledTimes(3);
  expect(send).not.toHaveBeenCalled();
  expect(onProgress.mock.calls.every(([progress]) => !progress.text)).toBe(true);
});

test.each(["history", "attachment", "partial evidence"])("a named flight question with %s still reaches the model", async (context) => {
  const question = context === "attachment" ? `${spanishFlightQuestion}\n\nNota: salgo de Stormwind.` : spanishFlightQuestion;
  const history = context === "history" ? [{ role: "user" as const, text: "Estoy en Stormwind." }] : [];
  const site = destinationFixture(spanishDestination, context === "partial evidence" ? true : undefined);
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: "¿En qué punto de vuelo estás ahora?" }, finish_reason: "stop" }] }]));
  const reply = await answerFree({ question, history, tools: [EVIDENCE_TOOL], site, send }, spanishFlightQuestion);
  expect(send).toHaveBeenCalledOnce();
  expect(reply.model).not.toBeNull();
  expect(reply.text).toContain("¿En qué punto de vuelo estás ahora?");
});

const resolvedFlight = {
  lookup: "How do I fly to Lakeshire?",
  claim: "Lakeshire: destination flight master in Redridge Mountains, listed for Alliance. Use this point if unlocked.",
};

async function contextualFlight(
  question: string, first: string, earlierReply: string, draft: string,
  checked = destinationFixture(resolvedFlight.claim),
  lookup = resolvedFlight.lookup,
  additionalEvidence?: Response,
) {
  const site = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ text: "No evidence found", answer: {
      evidence: [], unavailable: { predicate: "flight destination", message: "No recorded destination" },
    } }))
    .mockResolvedValueOnce(await checked("/api/tools/answer_sources"));
  const calls = [{ index: 0, id: "flight", type: "function",
    function: { name: "answer_sources", arguments: JSON.stringify({ question: lookup }) } }];
  if (additionalEvidence) {
    site.mockResolvedValueOnce(additionalEvidence);
    calls.push({ index: 1, id: "archive", type: "function",
      function: { name: "search_knowledge", arguments: JSON.stringify({ query: "Lakeshire" }) } });
  }
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(sse([{ choices: [{ delta: { tool_calls: calls }, finish_reason: "tool_calls" }] }]))
    .mockResolvedValueOnce(sse([{ choices: [{ delta: { content: draft }, finish_reason: "stop" }] }]));
  const reply = await answerFree({
    question, history: [{ role: "user", text: first }, { role: "assistant", text: earlierReply }],
    tools: [EVIDENCE_TOOL, ...TOOLS], site, send,
  }, question);
  expect(send).toHaveBeenCalledTimes(2);
  expect(site).toHaveBeenCalledTimes(additionalEvidence ? 3 : 2);
  expect(new URL(String(site.mock.calls[0]?.[0]), "https://everloot.app").searchParams.get("question")).toBe(question);
  expect(new URL(String(site.mock.calls[1]?.[0]), "https://everloot.app").searchParams.get("question")).toBe(lookup);
  expect(reply.model).toBe("everloot-free");
  return reply;
}

test.each([
  ["How can I fly there?", "Tell me about Lakeshire.", "Which part would you like to know?", "Lakeshire serves Alliance players who unlocked the flight point.", "Game files, unconfirmed"],
  ["How can I fly to Lakeshire?", "Tell me about Lakeshire.", "Which part would you like to know?", "Lakeshire serves Alliance players who unlocked the flight point.", "Game files, unconfirmed"],
  ["¿Cómo vuelo allá?", "Háblame de Lakeshire.", "¿Qué quieres saber?", "Lakeshire sirve a la Alianza si desbloqueaste el punto de vuelo.", "Archivos del juego, sin confirmar"],
  ["Comment prendre un vol pour y aller ?", "Parle-moi de Lakeshire.", "Que veux-tu savoir ?", "Le point de vol de Lakeshire est pour l\u2019Alliance si tu l\u2019as débloqué.", "Fichiers du jeu, non confirmé"],
])("keeps the provenance on a contextual flight answer: %s", async (question, first, earlierReply, draft, label) => {
  const reply = await contextualFlight(question, first, earlierReply, draft);
  expect(reply.text).toBe(`**${label}.**\n\n${draft}`);
  expect(reply).toMatchObject({ sources: [expect.stringContaining(destinationSource)], pages: [destinationPage] });
});

test.each([
  {
    question: "Which faction is it for, and do I need to unlock it?",
    first: "Tell me about the flight point at Lakeshire.",
    earlierReply: "I can check its details.",
    lookup: resolvedFlight.lookup,
    claim: `${resolvedFlight.claim} From WoW: Forever build 1.60.1.71346.`,
    draft: "The Lakeshire flight point is listed for the Alliance. You need to unlock it and have it on your flight map. From WoW: Forever build 1.60.1.71346.",
    label: "Game files, unconfirmed",
  },
  {
    question: "¿Para qué facción es y hace falta desbloquearlo?",
    first: "Háblame del punto de vuelo de Lakeshire.",
    earlierReply: "Puedo consultar sus datos.",
    lookup: spanishFlightQuestion,
    claim: `${spanishDestination} Versión de WoW: Forever 1.60.1.71346.`,
    draft: "El punto de vuelo de Lakeshire es para la Alianza. Hace falta desbloquearlo y que aparezca en tu mapa de vuelos. Versión de WoW: Forever 1.60.1.71346.",
    label: "Archivos del juego, sin confirmar",
  },
  {
    question: "Pour quelle faction est-il, et faut-il le débloquer ?",
    first: "Parle-moi du point de vol de Lakeshire.",
    earlierReply: "Je peux vérifier ses détails.",
    lookup: "Comment prendre un vol pour Lakeshire ?",
    claim: "Lakeshire : point de vol à Redridge Mountains pour l\u2019Alliance. Tu peux l\u2019utiliser si tu l\u2019as débloqué. Version de WoW: Forever : 1.60.1.71346.",
    draft: "Le point de vol de Lakeshire est pour l\u2019Alliance. Il faut le débloquer et qu\u2019il figure sur ta carte des vols. Version de WoW: Forever : 1.60.1.71346.",
    label: "Fichiers du jeu, non confirmé",
  },
])("keeps the provenance for a qualifier-only flight follow-up: $question", async ({ question, first, earlierReply, lookup, claim, draft, label }) => {
  const reply = await contextualFlight(question, first, earlierReply, draft, destinationFixture(claim), lookup);
  expect(reply.text).toBe(`**${label}.**\n\n${draft}`);
  expect(reply).toMatchObject({ sources: [expect.stringContaining(destinationSource)], pages: [destinationPage] });
});

test.each([
  ["partial lookup", "Tell me about Lakeshire.", "The flight point at Lakeshire may be usable.", true],
  ["unmentioned place", "Tell me about Booty Bay.", "The flight point at Lakeshire may be usable.", undefined],
  ["existing uncertainty", "Tell me about Lakeshire.", "The flight point at Lakeshire is listed in the game files, unconfirmed.", undefined],
] as const)("does not add a contextual flight label with %s", async (_why, first, draft, partial) => {
  const reply = await contextualFlight("How can I fly there?", first, "What would you like to know?", draft,
    destinationFixture(resolvedFlight.claim, partial));
  expect(reply.text).toBe(draft);
});

test("does not add a flight label when the earlier subject was not travel", async () => {
  const draft = "I can check which quests are available around Lakeshire.";
  const reply = await contextualFlight("Which faction is it for?", "Tell me about the Lakeshire quest.",
    "I can check its details.", draft);
  expect(reply.text).toBe(draft);
});

test.each([
  ["different destination", "How do I fly to Booty Bay?", "Tell me about Lakeshire.",
    "The flight point at Lakeshire is listed for the Alliance."],
  ["there used without referring to a destination", "Are there any flights to Booty Bay?", "Tell me about Lakeshire.",
    "The flight point at Lakeshire is listed for the Alliance."],
  ["a different word containing the destination", "How can I fly there?", "Tell me about Synthetic Lakeshirewood.",
    "The flight point at Lakeshire is listed for the Alliance."],
  ["an unrelated mention in the reply", "How can I fly there?", "Tell me about Lakeshire.",
    "Lakeshire has quests. The flight point at Booty Bay serves both factions."],
  ["flight wording elsewhere in history", "Which faction is it for?", "Tell me about Lakeshire. I also need a flight to Booty Bay.",
    "The flight point at Lakeshire is listed for the Alliance."],
])("does not label contextual flight evidence for %s", async (_reason, question, first, draft) => {
  const reply = await contextualFlight(question, first, "What would you like to know?", draft);
  expect(reply.text).toBe(draft);
});

const lakeshireFollowUp = {
  en: { fly: "How can I fly there?", about: "Tell me about Lakeshire.", faction: "Which faction is it for?",
    point: "The flight point at Lakeshire is listed for the Alliance.", label: "Game files, unconfirmed" },
  es: { fly: "¿Cómo vuelo allá?", about: "Háblame de Lakeshire.", faction: "¿Para qué facción es?",
    point: "El punto de vuelo de Lakeshire es para la Alianza.", label: "Archivos del juego, sin confirmar" },
  fr: { fly: "Comment prendre un vol pour y aller ?", about: "Parle-moi de Lakeshire.", faction: "Pour quelle faction est-il ?",
    point: "Le point de vol de Lakeshire est pour l\u2019Alliance.", label: "Fichiers du jeu, non confirmé" },
};

test.each([
  ["en", "I'm doing the Lakeshire quests and need a flight to Booty Bay."],
  ["en", "I need the flight point at Booty Bay after my Lakeshire quests."],
  ["en", "How do I fly from Lakeshire to Booty Bay?"],
  ["es", "Hago las misiones de Lakeshire y necesito un vuelo a Booty Bay."],
  ["es", "¿Hay un vuelo de Lakeshire a Booty Bay?"],
  ["fr", "Je fais les quêtes de Lakeshire et je cherche un vol pour Booty Bay."],
  ["fr", "Y a-t-il un vol de Lakeshire à Booty Bay ?"],
  ["en", "Lakeshire: flight point at Booty Bay, then walk to Lakeshire."],
  ["en", "lakeshire: flight point at booty bay"],
  ["en", "Is the flight point for Lakeshire at Booty Bay?"],
  ["es", "Lakeshire: punto de vuelo en Booty Bay y luego camino a Lakeshire."],
  ["fr", "Lakeshire : point de vol à Booty Bay, puis je marche vers Lakeshire."],
] as const)("does not label a faction follow-up when the earlier flight went elsewhere (%s): %s", async (language, first) => {
  const { faction, point } = lakeshireFollowUp[language];
  expect((await contextualFlight(faction, first, "Booty Bay", point)).text).toBe(point);
});

test.each([
  ["en", "Lakeshire has quests, and the flight point at Booty Bay serves both factions."],
  ["en", "Lakeshire serves Alliance players, and the flight point at Booty Bay serves both factions."],
  ["en", "Lakeshire serves Alliance players who unlocked the Booty Bay flight point."],
  ["en", "Fly to Booty Bay, then walk to Lakeshire."],
  ["en", "You can fly from Lakeshire to Booty Bay."],
  ["en", "The Lakeshire flight to Booty Bay is short."],
  ["es", "Lakeshire tiene misiones, y el punto de vuelo de Booty Bay sirve a las dos facciones."],
  ["es", "Vuela con un vuelo a Booty Bay y luego camina a Lakeshire."],
  ["fr", "Lakeshire a des quêtes, et le point de vol de Booty Bay sert les deux factions."],
  ["fr", "Prends un vol pour Booty Bay, puis marche vers Lakeshire."],
  ["en", "Lakeshire: flight point at Booty Bay, then walk to Lakeshire."],
  ["en", "Lakeshire: flight point in the Barrens."],
  ["en", "Lakeshire: flight point (Booty Bay), then walk."],
  ["en", "Lakeshire: flight master, listed for Alliance, at Booty Bay."],
  ["en", "Lakeshire has a flight point at Booty Bay."],
  ["en", "The closest flight point for Lakeshire is at Booty Bay."],
  ["en", "The flight point for Lakeshire is at Booty Bay."],
  ["en", "The flight point for Lakeshire is Booty Bay."],
  ["en", "Use the Booty Bay flight point for Lakeshire."],
  ["en", "Booty Bay is the flight point for Lakeshire."],
  ["en", "The Lakeshire flight point is at Booty Bay."],
  ["es", "Lakeshire: punto de vuelo en Booty Bay, luego camina a Lakeshire."],
  ["es", "Lakeshire: punto de vuelo de Booty Bay."],
  ["es", "El punto de vuelo más cercano para Lakeshire está en Booty Bay."],
  ["es", "El punto de vuelo para Lakeshire está en Booty Bay."],
  ["es", "El punto de vuelo de Lakeshire es Booty Bay."],
  ["fr", "Lakeshire : point de vol à Booty Bay, puis marche vers Lakeshire."],
  ["fr", "Lakeshire : point de vol de Booty Bay."],
  ["fr", "Le point de vol le plus proche pour Lakeshire est à Booty Bay."],
  ["fr", "Le point de vol pour Lakeshire est à Booty Bay."],
  ["en", "lakeshire: flight point in theramore"],
  ["en", "the lakeshire flight point is theramore"],
  ["en", "the lakeshire flight point is booty bay"],
  ["en", "lakeshire: flight point at the crossroads"],
  ["en", "The Lakeshire flight point is just outside Booty Bay."],
  ["en", "The Lakeshire flight point is a short walk from Booty Bay."],
  ["en", "The Lakeshire flight point is next to Booty Bay."],
  ["en", "The Lakeshire flight point is for the Alliance and located at Booty Bay."],
  ["en", "The Lakeshire flight point is south of booty bay."],
  ["en", "South of Lakeshire is a flight point."],
  ["en", "The Lakeshire flight point is to the south, in booty bay."],
  ["en", "lakeshire flight point, booty bay"],
  ["es", "El punto de vuelo de Lakeshire está justo a las afueras de Booty Bay."],
  ["es", "El punto de vuelo de Lakeshire está junto a Booty Bay."],
  ["es", "el punto de vuelo de lakeshire está al sur de theramore"],
  ["fr", "Le point de vol de Lakeshire est au port de Menethil."],
  ["fr", "Le point de vol de Lakeshire est juste devant Booty Bay."],
  ["fr", "Le point de vol de Lakeshire se trouve près d\u2019Auberdine."],
] as const)("does not label an answer whose flight belongs to another place (%s): %s", async (language, draft) => {
  const { fly, about } = lakeshireFollowUp[language];
  expect((await contextualFlight(fly, about, "?", draft)).text).toBe(draft);
});

// One rule for all three languages: a sentence that names a second place, or says "or" or "not", gets no label, even
// when it is right about the checked place.
test.each([
  ["en", "The Lakeshire flight point is in Lakeshire or Booty Bay."],
  ["es", "El punto de vuelo de Lakeshire está en Lakeshire o Booty Bay."],
  ["fr", "Le point de vol de Lakeshire est à Lakeshire ou Booty Bay."],
  ["en", "The Lakeshire flight point is not at Lakeshire but at Booty Bay."],
  ["es", "El punto de vuelo de Lakeshire no está en Lakeshire, sino en Booty Bay."],
  ["fr", "Le point de vol de Lakeshire n\u2019est pas à Lakeshire mais à Booty Bay."],
  ["en", "The flight point at Lakeshire isn\u2019t there."],
  ["es", "No hay punto de vuelo en Lakeshire."],
  ["fr", "Aucun point de vol à Lakeshire."],
  ["en", "Lakeshire flight point: for the Alliance or the Horde."],
  ["en", "Theramore is the flight point for Lakeshire."],
  ["en", "The flight point for Lakeshire is Ariden\u2019s Camp."],
  ["en", "The Lakeshire flight point is at goldshire."],
  ["en", "Booty Bay has quests, and the flight point at Lakeshire is for the Alliance."],
  ["en", "Lakeshire: flight point in the Redridge Mountains, near Stormwind."],
  ["en", "The Lakeshire flight point is for the Alliance, and Booty Bay has its own flight point."],
  ["en", "The Lakeshire flight point is for the Alliance, and the flight point at Booty Bay is for both factions."],
  ["en", "The Lakeshire flight point is just outside Lakeshire."],
  ["en", "The flight point at Lakeshire connects to the flight point at Booty Bay."],
  ["en", "You can fly from Booty Bay to **Lakeshire** if you unlocked it."],
  ["es", "Booty Bay tiene misiones, y el punto de vuelo de Lakeshire es para la Alianza."],
  ["es", "Puedes volar desde Booty Bay hasta Lakeshire si lo desbloqueaste."],
  ["fr", "Booty Bay a des quêtes, et le point de vol de Lakeshire est pour l\u2019Alliance."],
  ["fr", "Tu peux prendre un vol de Booty Bay à Lakeshire si tu l\u2019as débloqué."],
] as const)("gives no label to a sentence with a second place, \"or\" or \"not\" (%s): %s", async (language, draft) => {
  const { fly, about } = lakeshireFollowUp[language];
  expect((await contextualFlight(fly, about, "?", draft)).text).toBe(draft);
});

test.each([
  ["en", "Lakeshire: destination flight master in Redridge Mountains, listed for Alliance."],
  ["en", "Alliance players can use [Lakeshire](https://everloot.app/map?zone=1433)'s flight master."],
  ["es", "Lakeshire: punto de vuelo en Redridge Mountains para la Alianza."],
  ["fr", "Lakeshire : point de vol à Redridge Mountains pour l\u2019Alliance."],
  ["en", "The flight point for Lakeshire is in Redridge Mountains."],
  ["en", "The flight point for Lakeshire is listed for the Alliance."],
  ["en", "Lakeshire: flight point at Lakeshire, for the Alliance."],
  ["en", "Lakeshire has a flight point in the town."],
  ["en", "The Lakeshire flight point is open to Alliance players who unlocked it."],
  ["en", "The Lakeshire flight point (Alliance) is in the Redridge Mountains."],
  ["en", "the lakeshire flight point is in redridge mountains"],
  ["es", "El punto de vuelo de Lakeshire está disponible para la Alianza si lo desbloqueaste."],
  ["fr", "Le point de vol de Lakeshire est réservé à l\u2019Alliance."],
  ["en", "The Lakeshire flight point is on the Alliance side."],
  ["fr", "Le point de vol de Lakeshire est destiné à l\u2019Alliance."],
  ["es", "El punto de vuelo para Lakeshire está en Redridge Mountains."],
  ["es", "El punto de vuelo de Lakeshire es de la Alianza."],
  ["fr", "Le point de vol pour Lakeshire est à Redridge Mountains."],
  ["fr", "Le point de vol de Lakeshire est pour l\u2019Alliance, à Redridge Mountains."],
  ["en", "The Lakeshire flight point is accessible to Alliance players who unlocked it."],
  ["es", "El punto de vuelo de Lakeshire es exclusivo de la Alianza."],
  ["fr", "Le point de vol de Lakeshire est utilisable par l\u2019Alliance."],
] as const)("labels an answer whose flight belongs to the checked place (%s): %s", async (language, draft) => {
  const { fly, about, label } = lakeshireFollowUp[language];
  expect((await contextualFlight(fly, about, "?", draft)).text).toBe(`**${label}.**\n\n${draft}`);
});

test("keeps provenance on the held-out side and unlock follow-up", async () => {
  const draft = "Alliance players can use the Lakeshire flight point if they have unlocked it.";
  const reply = await contextualFlight("Which side can use it, and does it have to be unlocked first?",
    "Tell me about the flight point at Lakeshire.", "I can check its details.", draft);
  expect(reply.text).toBe(`**Game files, unconfirmed.**\n\n${draft}`);
  expect(reply).toMatchObject({ sources: [expect.stringContaining(destinationSource)], pages: [destinationPage] });
});

test("does not apply a contextual flight label to a reply with another tool source", async () => {
  const archive = "https://warcraft.wiki.gg/wiki/Lakeshire";
  const draft = "The flight point at Lakeshire is listed for Alliance players. The Wiki has a historical overview of the town.";
  const reply = await contextualFlight("How can I fly there?", "Tell me about Lakeshire.", "Which details are you looking for?",
    draft, destinationFixture(resolvedFlight.claim), resolvedFlight.lookup,
    Response.json({ text: `Historical overview of Lakeshire.\nSource: ${archive}` }));
  expect(reply.text).toBe(draft);
  expect(reply.sources).toEqual([expect.stringContaining(destinationSource), archive]);
});

test("a Spanish follow-up fallback translates captions even after a tool lookup in English", async () => {
  const question = "¿Y cómo vuelo allá?";
  const original = FLIGHT_EVIDENCE;
  const site = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ text: "No evidence found for that question.", answer: { evidence: [] } }))
    .mockResolvedValueOnce(Response.json({ text: original, answer: { evidence: [{ kind: "files" }] } }));
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "a", type: "function", function: {
      name: "answer_sources", arguments: '{"question":"Which Horde flight point is closest to Blasted Lands?"}',
    } }] }, finish_reason: "tool_calls" }] }]))
    .mockResolvedValueOnce(sse([{ choices: [{ delta: {}, finish_reason: "length" }] }]));
  const reply = await answerFree({ question, history: [{ role: "user", text: "¿Dónde queda Blasted Lands?" }], tools: [EVIDENCE_TOOL], site, send }, question);
  expect(reply).toMatchObject({ model: null, pages: ["https://everloot.app/map?zone=1435"] });
  expect(reply.text).toContain("Archivos del juego, sin confirmar");
  expect(reply.text).toContain("Fuente: https://everloot.app/database/download");
  expect(reply.text).toContain("Más: https://everloot.app/map?zone=1435");
  expect(reply.text).not.toContain("Game files, unconfirmed");
});

test("a Spanish greeting and an empty Spanish search have Spanish replies", async () => {
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: "No evidence found." }));
  expect((await searchOnly("Hola", site)).text).toMatch(/^Hola/);
  expect(site).not.toHaveBeenCalled();
  expect((await searchOnly("¿Dónde queda Synthetic Tallowfang?", site)).text).toContain("Everloot no encontró");
  expect(site).toHaveBeenCalledOnce();
});

test.each([
  { question: "¿Cómo vuelo a Lakeshire?", kinds: ["files"], text: "Usa el punto de vuelo de Lakeshire.", label: "**Archivos del juego, sin confirmar.**" },
  { question: "¿Cómo vuelo a Lakeshire?", kinds: ["files"], text: "El punto de vuelo de Lakeshire sigue sin confirmar." },
  { question: "¿Cómo vuelo a Lakeshire?", kinds: ["files"], text: "El punto de vuelo de Lakeshire no está confirmado." },
  { question: "Where do I fly?", kinds: ["files"], text: "The flight point is unconfirmed in play." },
  { question: "When do Writs reset?", kinds: ["curated"], text: "Writs are one-time quests." },
  { question: "What drops Linen Cloth?", kinds: ["observed"], text: "Players reported Linen Cloth." },
  { question: "Where is Lakeshire?", kinds: ["files", "observed"], text: "Lakeshire is in Redridge Mountains." },
  { question: "Where is Lakeshire?", kinds: ["files"], text: `${UNSOURCED} Lakeshire is in Redridge Mountains.` },
])("checked evidence of kinds $kinds keeps the correct provenance for $question", async ({ question, kinds, text, label }) => {
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: FLIGHT_EVIDENCE, answer: { evidence: kinds.map((kind) => ({ kind })) } }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: text } }] }]));
  const reply = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);
  expect(reply.text).toBe(label ? `${label}\n\n${text}` : text);
  expect(reply.model).toBe("everloot-free");
});

test.each(["OpenAI stream", "OpenAI JSON", "Anthropic stream"])("a truncated %s reply falls back to labelled flight evidence", async (format) => {
  const question = "blasted lands horde flight path";
  const fragment = "Fly there if you";
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: FLIGHT_EVIDENCE, answer: { evidence: [{ kind: "files" }] } }));
  const send = vi.fn<typeof fetch>(async () => {
    if (format === "Anthropic stream") return sse([
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: fragment } },
      { type: "message_delta", delta: { stop_reason: "max_tokens" } },
    ], true);
    if (format === "OpenAI JSON") return Response.json({ choices: [{ message: { role: "assistant", content: fragment }, finish_reason: "length" }] });
    return sse([
      { choices: [{ delta: { content: fragment }, finish_reason: null }] },
      { choices: [{ delta: {}, finish_reason: "length" }] },
      { choices: [], usage: { total_tokens: 1000 } },
    ]);
  });
  const provider = chatProvider(format === "Anthropic stream" ? "anthropic" : "openrouter")!;
  const result = await answer({ question, evidenceQuestion: question, history: [], tools: [EVIDENCE_TOOL], provider, model: "test-model", key: "test-key", site, send });
  expect(result.text).toContain("**Game files, unconfirmed:**");
  expect(result.text).toContain("Stonard in Swamp of Sorrows");
  expect(result.text).not.toContain(fragment);
  expect(result.model).toBeNull();
  expect(result.pages).toEqual(["https://everloot.app/map?zone=1435"]);
  expect(result.sources[0]).toContain("https://everloot.app/database/download");
  expect(send).toHaveBeenCalledTimes(1);
});

test("a truncated reply without evidence does not get a sourced fallback", async () => {
  const fragment = "My answer starts here";
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: fragment }, finish_reason: "length" }] }]));
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: "No evidence found for that question.", answer: { evidence: [] } }));
  const question = "What do these notes mean?";
  const result = await answer({ question, evidenceQuestion: question, history: [], tools: [EVIDENCE_TOOL],
    provider: chatProvider("openrouter")!, model: "test-model", key: "test-key", site, send });
  expect(result).toMatchObject({ text: fragment, model: "test-model", sources: [], pages: [] });
});

test.each(["empty response", "provider unavailable", "output limit"])("Spanish flight evidence stays in Spanish on %s and in search", async (failure) => {
  const question = "¿Cómo vuelo a Lakeshire?";
  const text = [
    "- [game files, found in game files and unconfirmed] Lakeshire: punto de vuelo en Redridge Mountains para la Alianza.",
    "  Source: https://everloot.app/database/download",
    "  More: https://everloot.app/map?zone=1433&x=25.3&y=59",
  ].join("\n");
  const site = vi.fn<typeof fetch>(async () => Response.json({ text, answer: { evidence: [{ kind: "files" }] } }));
  const fragment = "Para tomar el vuelo, primero";
  const send = vi.fn<typeof fetch>(async () => {
    if (failure === "provider unavailable") return new Response(null, { status: 429 });
    if (failure === "output limit") return sse([{ choices: [{ delta: { content: fragment }, finish_reason: "length" }] }]);
    return sse([{ choices: [{ delta: {}, finish_reason: "stop" }] }]);
  });
  const free = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);
  const search = await searchOnly(question, site);
  expect(free.text).toMatch(/^El modelo no llegó a responder\./);
  expect(free.text).not.toContain(fragment);
  for (const reply of [free, search]) {
    expect(reply.text).toContain("**Archivos del juego, sin confirmar:** Lakeshire: punto de vuelo en Redridge Mountains para la Alianza.");
    expect(reply).toMatchObject({
      model: null,
      sources: ["https://everloot.app/database/download"],
      pages: ["https://everloot.app/map?zone=1433&x=25.3&y=59"],
    });
  }
  expect(site).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledTimes(1);
});

test("French checked evidence keeps its language, links and uncertainty after truncation", async () => {
  const question = "Comment prendre un vol pour Lakeshire ?";
  const text = [
    "- [game files, found in game files and unconfirmed] Lakeshire : point de vol à Redridge Mountains.",
    "  Source: https://everloot.app/database/download",
    "  More: https://everloot.app/map?zone=1433",
  ].join("\n");
  const site = vi.fn<typeof fetch>(async () => Response.json({ text, answer: { evidence: [{ kind: "files" }] } }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: "Brouillon incomplet" }, finish_reason: "length" }] }]));
  const reply = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);
  expect(send).toHaveBeenCalledTimes(1);
  expect(String(send.mock.calls[0]?.[1]?.body)).toContain("Réponds en français");
  expect(String(site.mock.calls[0]?.[0])).toContain(new URLSearchParams({ question }).toString());
  expect(reply.text).toContain("Fichiers du jeu, non confirmé");
  expect(reply.text).toContain("En savoir plus :");
  expect(reply.text).not.toContain("Brouillon incomplet");
  expect(reply).toMatchObject({ model: null, sources: ["https://everloot.app/database/download"], pages: ["https://everloot.app/map?zone=1433"] });
});

test("a French question about an unrecorded drop rate names the item and source without a rate", async () => {
  const question = "À quelle fréquence Synthetic Ash Keeper lâche Synthetic Marsh Thread ?";
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: "answer_sources has no permitted evidence for the requested drop source.",
    answer: { unavailable: { predicate: "drop source", message: "No recorded drop source" }, evidence: [] } }));
  const send = vi.fn<typeof fetch>();
  const reply = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);
  expect(send).not.toHaveBeenCalled();
  expect(reply.text).toContain("aucun taux de butin");
  expect(reply.text).toContain("Synthetic Ash Keeper");
  expect(reply.text).toContain("Synthetic Marsh Thread");
  expect(reply.text).not.toContain("%");
});

test("a French question about the current level keeps an archive level out of model output", async () => {
  const question = "Quel est le niveau actuel de Tallowfang ?";
  const text = [
    "answer_sources has no permitted evidence for the requested level.",
    "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Tallowfang was level 28.",
    "  Source: https://warcraft.wiki.gg/wiki/Synthetic_Tallowfang",
  ].join("\n");
  const site = vi.fn<typeof fetch>(async () => Response.json({ text, answer: { unavailable: { predicate: "level", message: "No recorded level" }, evidence: [{ kind: "lore" }] } }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: "Tallowfang est actuellement de niveau 28." } }] }]));
  const reply = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);
  expect(send).not.toHaveBeenCalled();
  expect(reply.model).toBeNull();
  expect(reply.text).toContain("Pages connexes :");
  expect(reply.text.split("\n").filter((line) => line.includes("28"))).toEqual([
    "- **Warcraft Wiki 2023, peut différer dans WoW: Forever:** Tallowfang was level 28.",
  ]);
});

test.each([
  ["Can you tell me which route I should take to get there?", "Where are you starting from, and where do you want to go?"],
  ["I'm in Ironforge. Which route should I take to get there?", "Where do you want to go?"],
  ["I'm in Ironforge, how do I get there?", "Where do you want to go?"],
  ["How do I get to Orgrimmar from here?", "Where are you starting from?"],
  ["How do I get there from here?", "Where are you starting from, and where do you want to go?"],
  ["How do I get there from where I am?", "Where are you starting from, and where do you want to go?"],
  ["¿Me puedes decir qué ruta debo tomar para llegar allá?", "¿Desde dónde sales y a dónde quieres llegar?"],
  ["Estoy en Ironforge. ¿Qué ruta debo tomar para llegar allá?", "¿A dónde quieres llegar?"],
  ["Estoy en Ironforge, ¿cómo llego allá?", "¿A dónde quieres llegar?"],
  ["¿Cómo llego a Orgrimmar desde aquí?", "¿Desde dónde sales?"],
  ["¿Cómo llego allá desde aquí?", "¿Desde dónde sales y a dónde quieres llegar?"],
  ["¿Cómo llego ahí desde acá?", "¿Desde dónde sales y a dónde quieres llegar?"],
  ["como llego alla desde aca", "¿Desde dónde sales y a dónde quieres llegar?"],
])("%s asks for the missing travel endpoints before calling a provider", async (question, text) => {
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: "No evidence found for that question." }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: "Where is your destination?" } }] }]));
  const options = { question, history: [], tools: [EVIDENCE_TOOL], site, send };
  const free = await answerFree(options, question);
  const personal = await answer({ ...options, evidenceQuestion: question, provider: chatProvider("openrouter")!, model: "test-model", key: "test-key" });
  for (const reply of [free, personal]) {
    expect(reply).toEqual({ text, model: null, sources: [], pages: [], steps: [] });
  }
  expect(site).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test.each([
  { question: "How do I fly to Lakeshire?" },
  { question: "¿Cómo vuelo a Lakeshire?" },
  { question: "Which route should I take to level Mining to 150?" },
  { question: "How do I get to 300 Mining from here?" },
  { question: "How do I get to Journeyman Mining from here?" },
  { question: "How do I get to Exalted with Darnassus from here?" },
  { question: "¿Cómo llego a Exaltado desde aquí?" },
  { question: "What's a good route for farming Peacebloom?" },
  { question: "I'm in Orgrimmar and need to reach the Crossroads. Which route should I take to get there?" },
  { question: "Estoy en Orgrimmar y necesito ir a the Crossroads. ¿Qué ruta debo tomar para llegar allá?" },
  { question: "I'm in Stormwind. How do I get to Lakeshire from here?" },
  { question: "How do I get there from here?", history: [{ role: "user" as const, text: "I'm in Stormwind and need to reach Lakeshire." }] },
  { question: "How do I get there from here?", attachment: "\n\nTravel note: Stormwind to Lakeshire" },
])("$question keeps the existing answer path when it has context or another intent", async ({ question, history, attachment }) => {
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: "No evidence found for that question." }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: "The model can use this context." } }] }]));
  const reply = await answerFree({ question: question + (attachment ?? ""), history: history ?? [],
    tools: [EVIDENCE_TOOL], site, send }, question);
  expect(reply.text).toBe("The model can use this context.");
  expect(site).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
});

test("evidence lookup uses only the typed question when the model receives an attached note and conversation history", async () => {
  const calls: string[] = [];
  const question = "Where is the closest Horde flight point to Blasted Lands?";
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    expect(body.messages.at(-1).content).toContain("private project note");
    expect(body.tools.map((t: { function: { name: string } }) => t.function.name)).toContain("search_knowledge");
    return sse([{ choices: [{ delta: { content: "Stonard." } }] }]);
  });
  await answerFree({ question: `${question}\n\nprivate project note`, history: [{ role: "user", text: "private history" }], tools: [EVIDENCE_TOOL, ...TOOLS],
    site: site(calls), send: send as never,
  }, question);
  expect(calls).toEqual([`/api/tools/answer_sources?${new URLSearchParams({ question, limit: "3" })}`]);
});

test("a follow-up can resolve a game name from history and gets a final writing turn after the evidence check", async () => {
  const calls: string[] = [];
  const question = "Do I have to equip it?";
  const site = vi.fn(async (url: string) => {
    calls.push(new URL(url, "https://everloot.app").searchParams.get("question")!);
    return Response.json({ text: calls.length === 1 ? "No evidence found for that question." : "- [curated] Keep the Drakefire Amulet in your bags.\n  Source: https://everloot.app/guides/onyxia" });
  });
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.tools) {
      expect(body.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual(["answer_sources"]);
      return sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "answer_sources", arguments: '{"question":"Do I have to equip the Drakefire Amulet?"}' } }] } }] }]);
    }
    expect(body.messages.at(-1).content).toContain("Keep the Drakefire Amulet in your bags.");
    return sse([{ choices: [{ delta: { content: "Carry the Drakefire Amulet in your bags." } }] }]);
  });
  const r = await answerFree({ question, history: [{ role: "assistant", text: "The Drakefire Amulet is required to enter Onyxia’s Lair." }],
    tools: [EVIDENCE_TOOL, ...TOOLS], send: send as never, site: site as never,
  }, question);
  expect(calls).toEqual([question, "Do I have to equip the Drakefire Amulet?"]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(r.text).toContain("Carry the Drakefire Amulet");
});

test("an incomplete vendor lookup offers the site's relationship and vendor tools for the missing fact", async () => {
  const question = "Where can I buy Silk Cloth?";
  const message = "Observed sellers come from entity_relations; read their goods with vendor_page.";
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    expect(body.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual(["answer_sources", "entity_relations", "vendor_page"]);
    return sse([{ choices: [{ delta: { content: "I couldn't verify a vendor for Silk Cloth." } }] }]);
  });
  const site = vi.fn(async () => Response.json({ text: message, answer: { evidence: [], unavailable: { predicate: "vendor", message } } }));
  const tools = [EVIDENCE_TOOL, ...TOOLS, ...["entity_relations", "vendor_page"].map((name) => ({ ...EVIDENCE_TOOL, name }))];
  const r = await answerFree({ question, history: [], tools, send: send as never, site: site as never }, question);
  expect(r.text).toContain("couldn't verify a vendor");
  expect(site).toHaveBeenCalledTimes(1);
});

test("a visitor sees answer_sources' labelled pieces and their links, not the notes for AI clients", () => {
  expect(evidenceLines(EVIDENCE)).toBe([
    "- **Warcraft Wiki 2023, may differ in WoW: Forever:** Leeroy Jenkins is a valiant human paladin.",
    ...EVIDENCE.split("\n").slice(1, 3),
  ].join("\n"));
  // A notice on the first line (no page held every word) stays.
  expect(evidenceLines(`No page has every word.\n${EVIDENCE}`).split("\n")[0]).toBe("No page has every word.");
  // The note to AI clients about archive lore is for a model, not for the visitor reading the pieces.
  const note = "Archive lore is historical context, not confirmation of Forever gameplay. Do not infer recorded gameplay facts from it.";
  expect(evidenceLines(`${note}\n${EVIDENCE}`)).toBe(evidenceLines(EVIDENCE));
});

/** answer_sources' live text for "Where is Hogger?" on 11/27: its note to AI clients first, then a lore page as context. */
const HOGGER = [
  "answer_sources has no permitted evidence for the requested location; discover the record with search_knowledge and read it with get_entity. Subject matches are context only.",
  "Archive lore is historical context, not confirmation of Forever gameplay. Do not infer recorded gameplay facts from it.",
  "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Hogger: Hogger, chieftain of the Riverpaw pack, is a elite gnoll found atop his hill in southwestern Elwynn Forest.",
  "  Source: https://warcraft.wiki.gg/wiki/Hogger (CC-BY-SA-4.0, as of 2023-11-13)",
  "  More: https://everloot.app/lore/118664-hogger",
  "Further reading (links only, nothing fetched): Wowhead https://example.test",
].join("\n");
/** Words only the tools' notes to a model use: a visitor's answer never holds them. */
const TOOL_TEXT = /answer_sources|search_knowledge|get_entity|permitted evidence|context only|Tool error/;

test.each([
  ["What is the confirmed drop percentage from Hogger for an item called Azure Clockwork Kodo in WoW: Forever?", "Everloot's public data has no recorded drop rate for “Azure Clockwork Kodo” from “Hogger”."],
  ["What is the confirmed drop rate for Moonlit Ration from Tallowfang?", "Everloot's public data has no recorded drop rate for “Moonlit Ration” from “Tallowfang”."],
  ["What is the drop rate for Moonlit Ration from Tallowfang?", "Everloot's public data has no recorded drop rate for “Moonlit Ration” from “Tallowfang”."],
  ["¿Cuál es la probabilidad confirmada de caída para un objeto llamado Moonlit Ration que suelta Tallowfang?", "Los datos públicos de Everloot no registran la tasa de caída de «Moonlit Ration» de «Tallowfang»."],
  ["¿Cuál es la tasa de caída de Moonlit Ration que suelta Tallowfang?", "Los datos públicos de Everloot no registran la tasa de caída de «Moonlit Ration» de «Tallowfang»."],
  ["¿Qué tan seguido el Tallowfang suelta Moonlit Ration?", "Los datos públicos de Everloot no registran la tasa de caída de «Moonlit Ration» de «Tallowfang»."],
  ["¿Cuál es la tasa confirmada de caída para Colmillo de Lobo?", "Los datos públicos de Everloot no registran una tasa de caída para esa consulta."],
  ["What is the confirmed drop chance for Moonlit Ration or Frost Bat Wing from Tallowfang?", "Everloot's public data has no recorded drop rate for that question."],
  ["What is the confirmed drop chance for Moonlit Ration from him?", "Everloot's public data has no recorded drop rate for that question."],
])("%s stays unknown without showing unrelated archive results", async (question, expected) => {
  const site = vi.fn(async () => Response.json({
    text: HOGGER.replace("requested location", "requested drop source"),
    answer: { evidence: [{ kind: "lore" }], unavailable: { predicate: "drop source", message: "No permitted evidence for the requested drop source." } },
  }));
  const send = vi.fn(async () => sse([{ choices: [{ delta: {}, finish_reason: "stop" }] }]));
  const readers = [
    () => searchOnly(question, site as never),
    () => answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site: site as never, send: send as never }, question),
    () => answer({ provider: chatProvider("openrouter")!, model: "m", key: "k", question, evidenceQuestion: question,
      history: [], tools: [EVIDENCE_TOOL], site: site as never, send: send as never }),
  ];
  for (const read of readers) {
    expect(await read()).toMatchObject({
      text: expected,
      sources: [], pages: [], model: null,
    });
  }
  expect(site).toHaveBeenCalledTimes(3);
  expect(send).not.toHaveBeenCalled();
});

test("a Spanish request for a confirmed location still gets the location tools when evidence is missing", async () => {
  const question = "¿Cuál es la ubicación confirmada de Hogger?";
  const message = "No permitted evidence for the requested location.";
  const site = vi.fn<typeof fetch>(async () => Response.json({ text: message, answer: { evidence: [], unavailable: { predicate: "location", message } } }));
  const send = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(["answer_sources", "world_map_near"]);
    return sse([{ choices: [{ delta: { content: "La ubicación sigue sin confirmar." } }] }]);
  });
  const tools = [EVIDENCE_TOOL, { ...EVIDENCE_TOOL, name: "world_map_near" }];
  expect((await answerFree({ question, history: [], tools, site, send }, question)).text).toBe("La ubicación sigue sin confirmar.");
  expect(send).toHaveBeenCalledTimes(1);
});

test("each piece's source reads as a label a visitor understands, not the bracketed tag the tools give a model", () => {
  const tagged = [
    "- [game files, found in game files and unconfirmed] Deadmines: a dungeon, level 16, entered from Westfall at 38.2, 77.5.",
    "- [observed in play, 3 installs] Hogger was seen in Elwynn Forest.",
    "- [curated] Everloot's own note.",
  ].join("\n");
  expect(evidenceLines(tagged).split("\n")).toEqual([
    "- **Game files, unconfirmed:** Deadmines: a dungeon, level 16, entered from Westfall at 38.2, 77.5.",
    "- **Seen in play, 3 installs:** Hogger was seen in Elwynn Forest.",
    "- **Everloot:** Everloot's own note.",
  ]);
  expect(evidenceLines(tagged)).not.toContain("[");
});

test("a visitor never sees answer_sources' note to AI clients: a question it cannot answer says so plainly, then the context", () => {
  const shown = evidenceLines(HOGGER);
  expect(shown).not.toMatch(TOOL_TEXT);
  expect(shown.split("\n")[0]).toBe(NO_RECORDED_ANSWER);
  expect(shown).toContain("Hogger, chieftain of the Riverpaw pack");
  // Only the visitor notices answer_sources opens with stay on the first line: the some-words line and a respelling.
  expect(evidenceLines(`Read "thunderbluff" as "thunder bluff".\n${EVIDENCE}`).split("\n")[0]).toBe('Read "thunderbluff" as "thunder bluff".');
  expect(evidenceLines(`Use get_entity on this record.\n${EVIDENCE}`)).toBe(evidenceLines(EVIDENCE));
});

test("Where is Hogger? without a key: the lookup's tool notes and errors never reach the answer", async () => {
  const calls: string[] = [];
  const tools = vi.fn(async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify({ text: HOGGER }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await searchOnly("Where is Hogger?", tools);
  expect(calls).toEqual(["/api/tools/answer_sources?question=Where+is+Hogger%3F&limit=3"]);
  expect(r.text).not.toMatch(TOOL_TEXT);
  expect(r.text.startsWith(NO_RECORDED_ANSWER)).toBe(true);
  expect(r.pages).toEqual(["https://everloot.app/lore/118664-hogger"]);
  // An outage is recoverable in chat and does not expose the upstream error.
  const failed = vi.fn(async () => new Response(JSON.stringify({ error: "D1_ERROR: too many terms in compound SELECT" }), { status: 500 }));
  await expect(searchOnly("Where is Hogger?", failed as never)).rejects.toThrow("Everloot search is temporarily unavailable.");
});

test.each([
  {
    current: "Where is Tallowfang in WoW: Forever?", lore: "Who is Tallowfang in the archive?",
    gap: NO_RECORDED_ANSWER, label: "Warcraft Wiki 2023, may differ in WoW: Forever",
  },
  {
    current: "¿Dónde está Tallowfang en WoW: Forever?", lore: "¿Quién es Tallowfang en el archivo?",
    gap: "Los datos de Everloot aún no registran una respuesta a esa pregunta. Páginas relacionadas:",
    label: "Warcraft Wiki 2023, puede diferir de WoW: Forever",
  },
])("keeps archive information as context for $current after an empty model reply", async ({ current, lore, gap, label }) => {
  const claim = "Tallowfang: An archive account places this character in the Old Quarry.";
  const source = "https://example.test/tallowfang (CC-BY-SA-4.0, as of 2023-11-13)";
  const text = [
    "Archive lore is historical context, not confirmation of Forever gameplay.",
    `- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] ${claim}`,
    `  Source: ${source}`,
  ].join("\n");
  const message = "answer_sources has no permitted evidence for the requested location. Subject matches are context only.";
  const site = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    text: `${message}\n${text}`, answer: { evidence: [{ kind: "lore" }], unavailable: { predicate: "location", message } },
  })).mockResolvedValueOnce(Response.json({ text, answer: { evidence: [{ kind: "lore" }] } }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: {}, finish_reason: "stop" }] }]));
  const ask = (question: string) => answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);

  const result = await ask(current);
  expect(result.text.split("\n\n")[1]?.split("\n")[0]).toBe(gap);
  const archive = await ask(lore);
  expect(archive.text).not.toContain(gap);
  for (const reply of [result, archive]) {
    expect(reply.text).toContain(`**${label}:** ${claim}`);
    expect(reply).toMatchObject({ model: null, sources: [source] });
  }
  expect(site).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledTimes(2);
});

test.each([
  ["What level is the Villaeste blacksmith now?", NO_RECORDED_ANSWER, "The blacksmith is currently level 28."],
  ["¿Qué nivel tiene actualmente el herrero de Villaeste?", "Los datos de Everloot aún no registran una respuesta a esa pregunta.", "El herrero es de nivel 28 actualmente."],
])("%s does not stream a historical level as the present level", async (question, notice, incorrect) => {
  const message = "answer_sources has no permitted evidence for the requested level. Subject matches are context only.";
  const site = vi.fn<typeof fetch>(async () => Response.json({
    text: [message,
      "- [game files, found in game files and unconfirmed] Villaeste blacksmith: a vendor.",
      "  Source: https://everloot.app/database/download",
      "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] The blacksmith was level 28.",
      "  Source: https://warcraft.wiki.gg/wiki/Synthetic_Blacksmith (CC BY-SA 4.0, as of 2023-11-13)",
    ].join("\n"), answer: { evidence: [{ kind: "files" }, { kind: "lore" }], unavailable: { predicate: "level", message } },
  }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: incorrect }, finish_reason: "stop" }] }]));
  const onProgress = vi.fn();
  const options = { question, history: [], tools: [EVIDENCE_TOOL, { ...EVIDENCE_TOOL, name: "npc_page" }], site, send, onProgress };
  const replies = [await answerFree(options, question), await answer({ ...options, provider: chatProvider("openrouter")!, model: "m", key: "k", evidenceQuestion: question })];
  for (const reply of replies) {
    expect(reply.text.startsWith(notice)).toBe(true);
    expect(reply.text.split("\n").filter((line) => line.includes("28"))).toEqual([expect.stringMatching(/^- \*\*Warcraft Wiki 2023/)]);
    expect(reply.model).toBeNull();
    expect(reply.sources).toHaveLength(2);
  }
  expect(site).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
  expect(onProgress.mock.calls.every(([progress]) => !progress.text)).toBe(true);
});

test.each([
  ["What level is the Villaeste blacksmith now?", "files", "Villaeste blacksmith: level 11."],
  ["¿Qué nivel tenía el herrero de Villaeste según la Warcraft Wiki de 2023?", "lore", "En el archivo de 2023, el herrero era de nivel 28."],
])("%s still uses the model when its current or historical level is available", async (question, kind, claim) => {
  const tag = kind === "files" ? "game files, found in game files and unconfirmed" : "lore (Warcraft Wiki 2023, may differ in WoW: Forever)";
  const site = vi.fn<typeof fetch>(async () => Response.json({
    text: `- [${tag}] ${claim}\n  Source: https://everloot.app/database/download`, answer: { evidence: [{ kind }] },
  }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: claim }, finish_reason: "stop" }] }]));
  const reply = await answerFree({ question, history: [{ role: "user", text: "Tell me about the Villaeste blacksmith." }], tools: [EVIDENCE_TOOL], site, send }, question);
  expect(send).toHaveBeenCalledOnce();
  expect(reply.model).not.toBeNull();
  expect(reply.text).toContain(claim);
});

test.each([
  ["What level is Synthetic Tallowfang now?", "Synthetic Tallowfang is currently level 28.", NO_RECORDED_ANSWER],
  ["¿De qué nivel es Synthetic Tallowfang?", "Synthetic Tallowfang es de nivel 28 actualmente.", "Los datos de Everloot aún no registran"],
  ["Quel est le niveau actuel de Synthetic Tallowfang ?", "Synthetic Tallowfang est actuellement de niveau 28.", "Les données d\u2019Everloot ne permettent pas encore de répondre"],
])("the checked archive level stays historical after earlier turns: %s", async (question, forced, notice) => {
  const message = "answer_sources has no permitted evidence for the requested level. Subject matches are context only.";
  const source = "https://warcraft.wiki.gg/wiki/Synthetic_Tallowfang";
  const site = vi.fn<typeof fetch>(async () => Response.json({
    text: `${message}\n- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Synthetic Tallowfang was level 28.\n  Source: ${source}`,
    answer: { evidence: [{ kind: "lore" }], unavailable: { predicate: "level", message } },
  }));
  const send = vi.fn<typeof fetch>(async () => sse([{ choices: [{ delta: { content: forced }, finish_reason: "stop" }] }]));
  const onProgress = vi.fn<(progress: ChatProgress) => void>();
  const reply = await answerFree({ question, history: [{ role: "user", text: "Tell me about Synthetic Tallowfang." }, { role: "assistant", text: "The archive mentions it." }], tools: [EVIDENCE_TOOL], site, send, onProgress }, question);
  expect(reply.text).not.toContain(forced);
  expect(reply.text.startsWith(notice)).toBe(true);
  expect(reply.text.split("\n").filter((line) => line.includes("28"))).toEqual([expect.stringMatching(/^- \*\*Warcraft Wiki 2023/)]);
  expect(reply).toMatchObject({ model: null, sources: [source] });
  expect(onProgress.mock.calls.every(([progress]) => !progress.text)).toBe(true);
  expect(send).not.toHaveBeenCalled();
  expect(site).toHaveBeenCalledOnce();
  expect(new URL(String(site.mock.calls[0]![0]), "https://everloot.app").searchParams.get("question")).toBe(question);
});

describe.each(["free", "anthropic"] as const)("contextual level evidence (%s)", (provider) => {
  const archive: Evidence = {
    kind: "lore", claim: "Synthetic Tallowfang was a level 28 creature.",
    source: { title: "Synthetic Tallowfang", url: "https://warcraft.wiki.gg/wiki/Synthetic_Tallowfang" },
    licence: "CC-BY-SA-4.0", asOf: "2023-11-13", url: "https://everloot.app/lore/synthetic-tallowfang",
  };
  const files: Evidence = {
    kind: "files", claim: "Synthetic Tallowfang: level 11.",
    source: { title: "Game files", url: "https://everloot.app/database/download" },
    licence: "game files, build 12345", asOf: null,
  };
  const english = { typed: "What level is it now?", lookup: "What level is Synthetic Tallowfang now?",
    first: "Tell me about Synthetic Tallowfang.", earlierReply: "The archive has an entry for Synthetic Tallowfang.",
    forced: "Synthetic Tallowfang is currently level 28.",
    notice: NO_RECORDED_ANSWER, label: "Warcraft Wiki 2023, may differ in WoW: Forever" };
  const spanish = { typed: "¿De qué nivel es ahora?", lookup: "¿De qué nivel es Synthetic Tallowfang?",
    first: "Háblame de Synthetic Tallowfang.", earlierReply: "El archivo contiene una entrada sobre Synthetic Tallowfang.",
    forced: "Synthetic Tallowfang es de nivel 28 actualmente.",
    notice: "Los datos de Everloot aún no registran una respuesta a esa pregunta. Páginas relacionadas:",
    label: "Warcraft Wiki 2023, puede diferir de WoW: Forever" };

  function toolReply(evidence: Evidence[], missing?: "level" | "location", someWords?: true) {
    const guidance = missing === "level" ? "quest levels come from quest_page; zone records come from get_entity"
      : "discover the record with search_knowledge and read it with get_entity";
    const answer: AnswerSources = { evidence, furtherReading: [], dataAsOf: null, someWords, ...(missing ? { unavailable: {
      predicate: missing, message: `answer_sources has no permitted evidence for the requested ${missing}; ${guidance}. Subject matches are context only.`,
    } } : {}) };
    return Response.json({ answer, text: formatAnswerSources(answer, false) });
  }

  async function followUp(turn: typeof english, {
    initialGap = "level" as "level" | "location", checked = toolReply([archive], "level"), clarify = false,
  } = {}) {
    const site = vi.fn<typeof fetch>().mockResolvedValueOnce(toolReply([], initialGap)).mockResolvedValueOnce(checked);
    const send = vi.fn<typeof fetch>();
    const input = JSON.stringify({ question: turn.lookup });
    if (!clarify) send.mockResolvedValueOnce(provider === "free"
      ? sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function",
        function: { name: "answer_sources", arguments: input } }] }, finish_reason: "tool_calls" }] }])
      : sse([
        { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "c1", name: "answer_sources" } },
        { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: input } },
        { type: "message_delta", delta: { stop_reason: "tool_use" } },
      ], true));
    send.mockResolvedValueOnce(provider === "free"
      ? sse([{ choices: [{ delta: { content: turn.forced }, finish_reason: "stop" }] }])
      : sse([
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: turn.forced } },
        { type: "message_delta", delta: { stop_reason: "end_turn" } },
      ], true));
    const history = clarify ? [] : [{ role: "user" as const, text: turn.first }, { role: "assistant" as const, text: turn.earlierReply }];
    const onProgress = vi.fn();
    const options = { question: turn.typed, history, tools: [EVIDENCE_TOOL], site, send, onProgress };
    const reply = provider === "free" ? await answerFree(options, turn.typed)
      : await answer({ ...options, provider: chatProvider("anthropic")!, model: "synthetic", key: "", evidenceQuestion: turn.typed });
    const firstQuery = new URL(String(site.mock.calls[0]?.[0]), "https://everloot.app");
    expect(firstQuery.pathname).toBe("/api/tools/answer_sources");
    expect([...firstQuery.searchParams]).toEqual([["question", turn.typed], ["limit", "3"]]);
    expect(site).toHaveBeenCalledTimes(clarify ? 1 : 2);
    if (!clarify) {
      const secondQuery = new URL(String(site.mock.calls[1]?.[0]), "https://everloot.app");
      expect(secondQuery.pathname).toBe("/api/tools/answer_sources");
      expect([...secondQuery.searchParams]).toEqual([["question", turn.lookup]]);
    }
    return { reply, send, streamedText: onProgress.mock.calls.map(([progress]) => progress.text).join("\n") };
  }

  test.each([english, spanish, { ...spanish, lookup: english.lookup }])
  ("answers $typed from the dated evidence after looking up $lookup", async (turn) => {
    const { reply, send, streamedText } = await followUp(turn);
    expect.soft(streamedText).not.toContain(turn.forced);
    expect.soft(reply.text).not.toContain(turn.forced);
    expect.soft(reply.text.split("\n")[0]).toBe(turn.notice);
    expect.soft(reply.text.split("\n").filter((line) => line.includes("28"))).toEqual([`- **${turn.label}:** ${archive.claim}`]);
    expect.soft(reply).toMatchObject({ model: null, sources: [expect.stringContaining(archive.source.url)], pages: [archive.url] });
    expect(send).toHaveBeenCalledOnce();
  });

  test("answers normally when the resolving lookup provides a current level", async () => {
    const forced = "Game files, unconfirmed (build 12345): Synthetic Tallowfang is level 11. The 2023 Warcraft Wiki lists level 28 as historical context.";
    const { reply, send } = await followUp({ ...english, forced }, { checked: toolReply([files, archive]) });
    expect(reply.text).toBe(forced);
    expect(send).toHaveBeenCalledTimes(2);
  });

  test.each([
    { typed: "What level was it in the 2023 Warcraft Wiki?", forced: "The 2023 Warcraft Wiki lists Synthetic Tallowfang at level 28.", initialGap: "level" as const },
    { typed: "Where can I find it now?", forced: "Everloot has no recorded location for Synthetic Tallowfang.", initialGap: "location" as const },
  ])("keeps the model answer to $typed after an incidental present-level lookup", async ({ typed, forced, initialGap }) => {
    const { reply, send } = await followUp({ ...english, typed, forced }, { initialGap });
    expect(reply.text).toBe(forced);
    expect(send).toHaveBeenCalledTimes(2);
  });

  test("asks for the subject when there is no earlier turn", async () => {
    const forced = "Which creature do you mean?";
    const { reply, send } = await followUp({ ...english, forced }, { clarify: true });
    expect(reply.text).toBe(forced);
    expect(send).toHaveBeenCalledOnce();
  });

  test("keeps the model answer when the resolving lookup finds no archive evidence", async () => {
    const forced = "Everloot has no recorded level for Synthetic Tallowfang.";
    const { reply, send } = await followUp({ ...english, forced }, { checked: toolReply([], "level") });
    expect(reply.text).toBe(forced);
    expect(send).toHaveBeenCalledTimes(2);
  });

  test("keeps the model path when the lookup subject was absent from earlier user turns", async () => {
    const first = "Tell me about Synthetic Reed Keeper.";
    const forced = "Which creature did you mean?";
    const { reply, send } = await followUp({ ...english, first, forced });
    expect(reply.text).toBe(forced);
    expect(send).toHaveBeenCalledTimes(2);
  });

  test("puts the missing level notice before a partial-match warning from the resolving lookup", async () => {
    const { reply, send } = await followUp(english, { checked: toolReply([archive], "level", true) });
    expect(reply.text.split("\n")[0]).toBe(NO_RECORDED_ANSWER);
    expect(reply.text).toContain("No page has every word");
    expect(reply.text).toContain(`**${english.label}:** ${archive.claim}`);
    expect(send).toHaveBeenCalledOnce();
  });
});

test.each([
  ["What level is Tallowfang in Everloot's recorded data?", NO_RECORDED_ANSWER],
  ["¿De qué nivel es Tallowfang según los datos registrados?", "Los datos de Everloot aún no registran una respuesta a esa pregunta. Páginas relacionadas:"],
])("%s requests a direct answer for the checked data gap", async (question, notice) => {
  const message = "answer_sources has no permitted evidence for the requested level. Subject matches are context only.";
  const source = "https://example.test/tallowfang (CC-BY-SA-4.0, as of 2023-11-13)";
  const site = vi.fn<typeof fetch>(async () => Response.json({
    text: `${message}\n- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] Tallowfang: a level 28 elite worg.\n  Source: ${source}`,
    answer: { evidence: [{ kind: "lore" }], unavailable: { predicate: "level", message } },
  }));
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 429 }));
  const reply = await answerFree({ question, history: [], tools: [EVIDENCE_TOOL], site, send }, question);

  const request = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
  expect(request.tools).toBeUndefined();
  expect(request.messages.at(-1).content).toContain("When the requested fact is missing, explain what is unrecorded");
  expect(reply.text.split("\n\n")[1]?.split("\n")[0]).toBe(notice);
  expect(reply.text).toMatch(/Warcraft Wiki 2023.*Tallowfang: a level 28 elite worg\./);
  expect(reply).toMatchObject({ model: null, sources: [source] });
  expect(site).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
});

test("stopping an answer aborts the in-flight Everloot tool and skips the next provider request", async () => {
  const ctl = new AbortController();
  const send = vi.fn(async () => sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "search_knowledge", arguments: '{"query":"Hogger"}' } }] } }] }]));
  const site = vi.fn(async (_url: string, init?: RequestInit) => {
    ctl.abort();
    expect(init?.signal).toBe(ctl.signal);
    return Response.json({ text: HIT });
  });
  await expect(answer({ provider: chatProvider("openrouter")!, model: "test", key: "key", history: [],
    question: "Where is Hogger?", tools: TOOLS, send: send as never, site: site as never, signal: ctl.signal,
  })).rejects.toMatchObject({ name: "AbortError" });
  expect(send).toHaveBeenCalledTimes(1);
  expect(site).toHaveBeenCalledTimes(1);
});

test("a provider that finishes with empty text still shows the evidence its lookup returned", async () => {
  const send = vi.fn()
    .mockResolvedValueOnce(sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "answer_sources", arguments: '{"question":"Who is Leeroy Jenkins?"}' } }] } }] }]))
    .mockResolvedValueOnce(sse([{ choices: [{ delta: {}, finish_reason: "stop" }] }]));
  const reply = await answer({ provider: FREE_PROVIDER, model: "test", key: "", history: [], question: "Who is Leeroy Jenkins?",
    tools: [EVIDENCE_TOOL], send: send as never, site: site([]),
  });
  expect(reply.text).toContain(MODEL_STOPPED);
  expect(reply.text).toContain("Warcraft Wiki 2023, may differ in WoW: Forever");
  expect(reply.pages).toEqual(["https://everloot.app/lore/1-leeroy-jenkins"]);
});

test("the free model can only run tools offered for the turn", async () => {
  const calls: string[] = [];
  const send = vi.fn()
    .mockResolvedValueOnce(sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "my_builds", arguments: "{}" } }] } }] }]))
    .mockResolvedValueOnce(sse([{ choices: [{ delta: { content: "Which build are you using?" } }] }]));
  const reply = await answerFree({ question: "Can you check my build?", history: [], tools: [EVIDENCE_TOOL], send: send as never, site: site(calls) }, "Can you check my build?");
  expect(calls).toEqual(["/api/tools/answer_sources?question=Can+you+check+my+build%3F&limit=3"]);
  expect(reply.steps).toEqual([]);
  expect(reply.text).toBe("Which build are you using?");
});

test("sources are the distinct Source lines in order", () => {
  expect(sourcesIn(HIT + HIT)).toEqual(["https://warcraft.wiki.gg/wiki/Leeroy_Jenkins (CC-BY-SA-4.0, retrieved 2023-11-13)"]);
});

test("tools load from the published schema files without their $schema and $id", async () => {
  const send = vi.fn(async (_url: string) => new Response(JSON.stringify({ title: "T", description: "D", inputSchema: { $schema: "x", $id: "y", type: "object", properties: {} } }), { status: 200 }));
  const tools = await loadTools(send as never);
  expect(tools.map((t) => t.name)).toEqual([...CHAT_TOOLS]);
  expect(send.mock.calls[0][0]).toBe("/schema/mcp/search_knowledge.json");
  expect(tools[0]).toEqual({ name: "search_knowledge", description: "T. D", inputSchema: { type: "object", properties: {} } });
});

test("my_builds is offered only for a signed-in visitor, with its one line and a slug argument", async () => {
  const send = vi.fn(async (_url: string) => new Response(JSON.stringify({ title: "T", inputSchema: { type: "object", properties: {} } }), { status: 200 }));
  expect((await loadTools(send as never)).map((t) => t.name)).toEqual([...CHAT_TOOLS]);
  const tools = await loadTools(send as never, true);
  expect(tools.map((t) => t.name)).toEqual([...CHAT_TOOLS, "my_builds"]);
  expect(tools.at(-1)).toEqual(ACCOUNT_TOOL);
  expect(ACCOUNT_TOOL.description).toBe(MY_BUILDS_LINE);
  expect(ACCOUNT_TOOL.inputSchema).toMatchObject({ properties: { slug: { type: "string", pattern: "^[A-Za-z0-9]{8}$" } } });
  // The schema files are fetched for the public tools only; my_builds has none.
  expect(send.mock.calls.map((c) => c[0])).not.toContain("/schema/mcp/my_builds.json");
});

test("signed in means /api/auth/me names a user; anything else is signed out", async () => {
  const me = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as never;
  expect(await signedIn(me({ user: { id: "u", name: "Thrall#1" } }))).toBe(true);
  expect(await signedIn(me({ user: null }))).toBe(false);
  expect(await signedIn(me({ error: "down" }, 503))).toBe(false);
  expect(await signedIn(vi.fn(async () => { throw new TypeError("offline"); }) as never)).toBe(false);
});

describe("tool calls", () => {
  test("my_builds goes to /api/tools like the others; the site answers the refusal when signed out", async () => {
    const calls: string[] = [];
    expect(await callTool("my_builds", { slug: "AbCd1234" }, site(calls))).toBe(HIT);
    expect(calls).toEqual(["/api/tools/my_builds?slug=AbCd1234"]);
    const refused = vi.fn(async () => new Response(JSON.stringify({ error: MY_BUILDS_REFUSAL }), { status: 401 }));
    expect(await callTool("my_builds", {}, refused as never)).toBe(`Tool error: ${MY_BUILDS_REFUSAL}`);
  });

  test("go to /api/tools with plain arguments in the query string", async () => {
    const calls: string[] = [];
    expect(await callTool("item_page", { itemId: 19019, nested: { no: 1 }, empty: null }, site(calls))).toBe(HIT);
    expect(calls).toEqual(["/api/tools/item_page?itemId=19019"]);
  });
  test("an unknown tool or a failing call comes back as text for the model", async () => {
    expect(await callTool("delete_everything", {}, site([]))).toMatch(/no tool named/);
    const bad = vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "itemId must be a number" }), { status: 400 }));
    expect(await callTool("item_page", { itemId: "x" }, bad as never)).toBe("Tool error: itemId must be a number");
  });
});

test("without a key the answer is the search hits, or no sourced answer", async () => {
  const r = await searchOnly("Leeroy Jenkins", site([]));
  expect(r).toMatchObject({ model: null, sources: [expect.stringContaining("Leeroy_Jenkins")] });
  const none = vi.fn(async () => new Response(JSON.stringify({ text: "No results." }), { status: 200 }));
  expect((await searchOnly("whos is leroy jenkins", none as never)).text).toBe(NO_SOURCED_ANSWER);
});

test("without a key, a question asking for the best gets the facts to compare and says it is not a pick", async () => {
  const r = await searchOnly("whats the best racial for warlock on horde", site([]));
  expect(r.text.startsWith(`${RANKING_NOTE}\n\n`)).toBe(true);
  expect(r.sources).toEqual([expect.stringContaining("Leeroy_Jenkins")]);
  expect((await searchOnly("Leeroy Jenkins", site([]))).text).not.toContain(RANKING_NOTE);
  const none = vi.fn(async () => new Response(JSON.stringify({ text: "No results." }), { status: 200 }));
  expect((await searchOnly("which race should i pick", none as never)).text).toBe(NO_SOURCED_ANSWER);
  for (const q of ["is orc better than undead", "strongest warlock race", "what do you recommend for a warlock"]) expect(asksForRanking(q)).toBe(true);
  for (const q of ["Leeroy Jenkins", "where does Linen Cloth drop", "Bested by the Bog"]) expect(asksForRanking(q)).toBe(false);
});

test("OpenRouter: the streamed tool call is rebuilt, run on this site, and the answer streams with its sources", async () => {
  const calls: string[] = [];
  const bodies: { stream?: boolean; tools: unknown[]; messages: { role: string }[] }[] = [];
  const headers: Record<string, string>[] = [];
  const send = vi.fn(async (_url: string, init: { body: string; headers: Record<string, string> }) => {
    bodies.push(JSON.parse(init.body)); headers.push(init.headers);
    return bodies.length === 1
      ? sse([
        { model: "deepseek/deepseek-v4.1-flash", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "search_knowledge", arguments: "" } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "{\"query\":\"Leeroy" } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: " Jenkins\"}" } }] } }] },
      ])
      : sse([{ choices: [{ delta: { content: "A human paladin" } }] }, { choices: [{ delta: { content: " famous for charging in." } }] }]);
  });
  const progress: unknown[] = [];
  const r = await answer({ provider: chatProvider("openrouter")!, model: "deepseek/deepseek-v4.1-flash", key: "sk-or-v1-test", history: [], question: "whos is leroy jenkins", tools: TOOLS, send: send as never, site: site(calls), onProgress: (p) => progress.push(p) });
  expect(send.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/chat/completions");
  expect(headers[0].authorization).toBe("Bearer sk-or-v1-test");
  expect(bodies[0].stream).toBe(true);
  expect(calls).toEqual(["/api/tools/search_knowledge?query=Leeroy+Jenkins"]);
  expect(bodies[1].messages.slice(-2).map((m) => m.role)).toEqual(["assistant", "tool"]);
  expect(progress).toEqual([{ text: "", tool: "search_knowledge" }, { text: "A human paladin", tool: null }, { text: "A human paladin famous for charging in.", tool: null }]);
  expect(r).toMatchObject({ text: "A human paladin famous for charging in.", model: "deepseek/deepseek-v4.1-flash", steps: [{ tool: "search_knowledge" }] });
  expect(r.sources).toHaveLength(1);
});

test("Anthropic: the browser header is sent, the tool_use input is pieced together, and the reply streams", async () => {
  const calls: string[] = [];
  const bodies: { messages: { role: string; content: unknown }[] }[] = [];
  const headers: Record<string, string>[] = [];
  const send = vi.fn(async (_url: string, init: { body: string; headers: Record<string, string> }) => {
    bodies.push(JSON.parse(init.body)); headers.push(init.headers);
    return bodies.length === 1
      ? sse([
        { type: "message_start", message: { model: "claude-sonnet-5-5" } },
        { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: "search_knowledge" } },
        { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{\"query\": \"Leeroy" } },
        { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: " Jenkins\"}" } },
        { type: "message_delta", delta: { stop_reason: "tool_use" } },
      ], true)
      : sse([
        { type: "message_start", message: { model: "claude-sonnet-5-5" } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "A valiant" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: " human paladin." } },
        { type: "message_delta", delta: { stop_reason: "end_turn" } },
      ], true);
  });
  const r = await answer({ provider: chatProvider("anthropic")!, model: "claude-sonnet-5-5", key: "sk-ant-test", history: [{ role: "user", text: "hi" }, { role: "assistant", text: "hello" }], question: "who is leeroy", tools: TOOLS, send: send as never, site: site(calls) });
  expect(send.mock.calls[0][0]).toBe("https://api.anthropic.com/v1/messages");
  expect(headers[0]).toMatchObject({ "x-api-key": "sk-ant-test", "anthropic-dangerous-direct-browser-access": "true" });
  expect(calls).toEqual(["/api/tools/search_knowledge?query=Leeroy+Jenkins"]);
  expect(bodies[1].messages.at(-2)).toEqual({ role: "assistant", content: [{ type: "tool_use", id: "t1", name: "search_knowledge", input: { query: "Leeroy Jenkins" } }] });
  expect(bodies[1].messages.at(-1)).toMatchObject({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: HIT }] });
  expect(r).toMatchObject({ text: "A valiant human paladin.", model: "claude-sonnet-5-5", sources: [expect.stringContaining("Leeroy_Jenkins")] });
});

test("provider errors name the provider and the message, in a body or inside the stream", async () => {
  const http = vi.fn(async () => new Response(JSON.stringify({ error: { message: "invalid x-api-key" } }), { status: 401 }));
  await expect(answer({ provider: chatProvider("anthropic")!, model: "m", key: "k", history: [], question: "q", tools: TOOLS, send: http as never, site: site([]) }))
    .rejects.toThrow("Anthropic: HTTP 401, invalid x-api-key");
  const inStream = vi.fn(async () => sse([{ error: { message: "Rate limit exceeded" } }]));
  await expect(answer({ provider: chatProvider("openrouter")!, model: "m", key: "k", history: [], question: "q", tools: TOOLS, send: inStream as never, site: site([]) }))
    .rejects.toThrow("openrouter.ai: Rate limit exceeded");
});

test("small talk without a key gets the page's own line and no lookup; a real question still searches", async () => {
  const calls: string[] = [];
  for (const q of ["hi", "Hello!", "thank you", "ok cool", "testing"]) {
    expect(smallTalk(q)).toBe(true);
    expect((await searchOnly(q, site(calls))).text).toBe(SMALL_TALK_REPLY);
  }
  expect(calls).toEqual([]);
  for (const q of ["hi where is Leeroy", "Linen Cloth", "what drops the hi-tech supergun"]) expect(smallTalk(q)).toBe(false);
  await searchOnly("Linen Cloth", site(calls));
  expect(calls).toHaveLength(1);
});

test("a provider that fails after the tools answered gives what they found, not nothing", async () => {
  const calls: string[] = [];
  let turns = 0;
  const send = vi.fn(async () => turns++ === 0
    ? sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "search_knowledge", arguments: "{\"query\":\"Leeroy\"}" } }] } }] }])
    : new Response(JSON.stringify({ error: { message: "upstream relay failed" } }), { status: 502 }));
  const r = await answer({ provider: chatProvider("openrouter")!, model: "m", key: "k", history: [], question: "who is leeroy", tools: TOOLS, send: send as never, site: site(calls) });
  // The 502 was asked once more before it counted, then the tool output came back as the reply.
  expect(send).toHaveBeenCalledTimes(3);
  expect(r.model).toBeNull();
  expect(r.text).toContain(`${MODEL_STOPPED}. What Everloot found:`);
  // The provider's own words go to the page's alert, not into the answer that is saved.
  expect(r.text).not.toMatch(/502|upstream relay failed/);
  expect(r.stopped).toMatchObject({ status: 502, detail: "upstream relay failed" });
  expect(r.text).toContain("Leeroy Jenkins is a valiant human paladin.");
  expect(r).toMatchObject({ steps: [{ tool: "search_knowledge" }], sources: [expect.stringContaining("Leeroy_Jenkins")] });
  expect(answerOrigin(r)).toEqual({ everloot: true, model: false });
});

test("when the model stops after answer_sources, what it found is shown without the tool's notes to the model", async () => {
  let turns = 0;
  const send = vi.fn(async () => turns++ === 0
    ? sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "answer_sources", arguments: "{\"question\":\"Where is Hogger?\"}" } }] } }] }])
    : new Response(JSON.stringify({ error: { message: "upstream relay failed" } }), { status: 502 }));
  const tools = vi.fn(async () => new Response(JSON.stringify({ text: HOGGER }), { status: 200 })) as unknown as typeof fetch;
  const r = await answer({ provider: chatProvider("openrouter")!, model: "m", key: "k", history: [], question: "Where is Hogger?", tools: [EVIDENCE_TOOL], send: send as never, site: tools });
  expect(r.text).toContain(MODEL_STOPPED);
  expect(r.text).toContain("Hogger, chieftain of the Riverpaw pack");
  expect(r.text).not.toMatch(TOOL_TEXT);
});

test("a failure before any lookup is still thrown, and a 5xx is retried once only", async () => {
  const http = vi.fn(async () => new Response(JSON.stringify({ error: { message: "overloaded" } }), { status: 503 }));
  await expect(answer({ provider: chatProvider("openrouter")!, model: "m", key: "k", history: [], question: "q", tools: TOOLS, send: http as never, site: site([]) }))
    .rejects.toThrow("openrouter.ai: HTTP 503, overloaded");
  expect(http).toHaveBeenCalledTimes(2);
  const auth = vi.fn(async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 }));
  await expect(answer({ provider: chatProvider("openrouter")!, model: "m", key: "k", history: [], question: "q", tools: TOOLS, send: auth as never, site: site([]) }))
    .rejects.toThrow("HTTP 401");
  expect(auth).toHaveBeenCalledTimes(1);
});

test("an Ollama that cannot be reached says how to let the page in", async () => {
  const down = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
  await expect(answer({ provider: chatProvider("ollama")!, model: "qwen3", key: "", history: [], question: "q", tools: TOOLS, send: down as never, site: site([]) }))
    .rejects.toThrow(/OLLAMA_ORIGINS=https:\/\/everloot\.app/);
});

test("a stream without indexes treats each tool piece as a whole call", async () => {
  const r = await readOpenAiStream(sse([{ choices: [{ delta: { tool_calls: [{ id: "a", function: { name: "get_entity", arguments: "{\"id\":1}" } }] } }] }, { choices: [{ delta: { tool_calls: [{ id: "b", function: { name: "get_entity", arguments: "{\"id\":2}" } }] } }] }]).body!, () => {});
  expect(r.message.tool_calls?.map((c) => c.function.arguments)).toEqual(["{\"id\":1}", "{\"id\":2}"]);
});

describe("Everloot first", () => {
  test("the tool policy covers every tool once, database, wiki and lore, market, then builds, and the model's own knowledge only after", () => {
    expect(TOOL_POLICY.map((g) => g.label)).toEqual(["the database", "the wiki and lore archive", "the market", "builds and talents"]);
    const listed = TOOL_POLICY.flatMap((g) => g.tools);
    expect([...listed].sort()).toEqual([...CHAT_TOOLS, "my_builds"].sort());
    expect(new Set(listed).size).toBe(listed.length);
    // The prompt names the groups in that order, and the own-knowledge fallback comes after all of them.
    const at = TOOL_POLICY.map((g) => SYSTEM.indexOf(g.label));
    expect(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1]))).toBe(true);
    expect(SYSTEM.indexOf("your own knowledge")).toBeGreaterThan(at.at(-1)!);
    expect(SYSTEM.indexOf("Everloot's data comes first")).toBeLessThan(at[0]);
    expect(SYSTEM).toContain(UNSOURCED);
  });

  test("which race to pick for a class is a builds question: class_races sits with the talent trees", () => {
    expect(CHAT_TOOLS).toContain("class_races");
    expect(TOOL_POLICY.find((g) => g.label === "builds and talents")?.tools).toEqual(["talent_tree", "class_races", "my_builds"]);
  });

  test("an answer's Everloot pages come from the tools' More lines; sources lose their licence note", async () => {
    const page = "[item] Linen Cloth\nDropped by humanoids.\nMore: https://everloot.app/database/item/2589\nSource: https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)\nMore: https://evil.example/x";
    expect(pagesIn(page + "\n" + page)).toEqual(["https://everloot.app/database/item/2589"]);
    expect(sourceLink("https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)")).toEqual({ href: "https://warcraft.wiki.gg/wiki/Linen_Cloth", label: "warcraft.wiki.gg/wiki/Linen_Cloth" });
    expect(sourceLink("Everloot observations")).toBeNull();
    const one = vi.fn(async () => new Response(JSON.stringify({ text: page }), { status: 200 }));
    expect((await searchOnly("linen", one as never)).pages).toEqual(["https://everloot.app/database/item/2589"]);
  });

  test("labels: From Everloot when the tools backed it, From the model when it answered alone or said so", () => {
    const base = { text: "Tailors make it.", model: "m", sources: [] as string[], pages: [] as string[] };
    expect(answerOrigin({ ...base, pages: ["https://everloot.app/x"] })).toEqual({ everloot: true, model: false });
    expect(answerOrigin({ ...base, sources: ["https://warcraft.wiki.gg/wiki/X"] })).toEqual({ everloot: true, model: false });
    expect(answerOrigin(base)).toEqual({ everloot: false, model: true });
    expect(answerOrigin({ ...base, pages: ["https://everloot.app/x"], text: `Drops in Elwynn. ${UNSOURCED} it is common.` })).toEqual({ everloot: true, model: true });
    expect(answerOrigin({ ...base, text: NO_SOURCED_ANSWER })).toEqual({ everloot: false, model: false });
    expect(answerOrigin({ ...base, model: null, sources: ["s"] })).toEqual({ everloot: true, model: false });
  });
});

describe("testing a key", () => {
  const ok = (body: unknown = {}) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200 }));

  test("each provider is asked with a free request, straight from the browser", async () => {
    const ant = ok({ data: [] });
    expect(await testKey(chatProvider("anthropic")!, "claude-sonnet-5-5", "sk-ant-x", ant as never)).toBe("Anthropic accepted the key.");
    expect(ant.mock.calls[0][0]).toBe("https://api.anthropic.com/v1/models?limit=1");
    expect(ant.mock.calls[0][1]?.headers).toMatchObject({ "x-api-key": "sk-ant-x", "anthropic-dangerous-direct-browser-access": "true" });
    const or = ok({ data: {} });
    expect(await testKey(chatProvider("openrouter")!, "m", "sk-or-x", or as never)).toBe("OpenRouter accepted the key.");
    expect(or.mock.calls[0]).toEqual(["https://openrouter.ai/api/v1/key", { headers: { authorization: "Bearer sk-or-x" } }]);
    const ol = ok({ data: [{ id: "qwen3:8b" }] });
    expect(await testKey(chatProvider("ollama")!, "qwen3:8b", "", ol as never)).toBe("Ollama answered and has qwen3:8b.");
    expect(await testKey(chatProvider("ollama")!, "llama4", "", ol as never)).toMatch(/not pulled yet. Run: ollama pull llama4/);
  });

  test("a refused key names the provider and its reason", async () => {
    const bad = vi.fn(async () => new Response(JSON.stringify({ error: { message: "invalid x-api-key" } }), { status: 401 }));
    await expect(testKey(chatProvider("anthropic")!, "m", "sk-ant-x", bad as never)).rejects.toThrow("Anthropic: HTTP 401, invalid x-api-key");
  });
});


describe("price questions", () => {
  const LINEN = [{ type: "item", id: 2589, label: "Linen Cloth", href: "/database/items/2589", quality: 1 }];
  /** The site: item search, then the market tool's HTTP answer. */
  function market(calls: string[], tool: () => Response = () => Response.json({ tool: "market_value", answer: FIXTURE_STRUCTURED, text: "ignored long text" })) {
    return vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith("/search/suggest?")) return Response.json({ results: LINEN });
      if (url.startsWith("/api/tools/market_value?")) return tool();
      throw new Error(`Unexpected request ${url}`);
    }) as unknown as typeof fetch;
  }

  test("a priced item answers from market_value with no model and no knowledge search", async () => {
    const calls: string[] = [];
    const reply = await marketReply("What is the price of Linen Cloth on Forever?", { send: market(calls) });
    expect(reply).toEqual({
      text: FIXTURE_ANSWER, model: null, sources: [], pages: [FIXTURE_URL],
      steps: [{ tool: "market_value", input: JSON.stringify({ realm: "Forever", itemId: 2589 }), chars: FIXTURE_ANSWER.length }],
    });
    expect(calls).toEqual(["/search/suggest?q=Linen+Cloth&in=item", "/api/tools/market_value?realm=Forever&itemId=2589"]);
    expect(calls.some((u) => u.includes("search_knowledge"))).toBe(false);
  });

  test("an item id needs no name search", async () => {
    const calls: string[] = [];
    await marketReply("price 2589 on Forever", { send: market(calls) });
    expect(calls).toEqual(["/api/tools/market_value?realm=Forever&itemId=2589"]);
  });

  test("a question that is not about a price is not handled: no request at all", async () => {
    const calls: string[] = [];
    expect(await marketReply("Where does Linen Cloth drop?", { send: market(calls) })).toBeNull();
    expect(calls).toEqual([]);
  });

  test("no realm is a question back with no market request", async () => {
    const calls: string[] = [];
    const reply = await marketReply("price 2589", { send: market(calls) });
    expect(reply?.text).toMatch(/which realm/i);
    expect(reply).toMatchObject({ model: null, pages: [], sources: [] });
    expect(calls).toEqual([]);
  });

  test("a market that cannot be read says so instead of failing the chat", async () => {
    const reply = await marketReply("price 2589 on Forever", { send: market([], () => Response.json({ ok: false, error: "Knowledge release unavailable." }, { status: 503 })) });
    expect(reply?.text).toMatch(/could not be read.*unrecorded, not zero/);
    expect(reply?.pages).toEqual([FIXTURE_URL]);
  });

  test("a stop reaches the request and ends the answer", async () => {
    const ctl = new AbortController();
    const send = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))))) as unknown as typeof fetch;
    const pending = marketReply("price 2589 on Forever", { send, signal: ctl.signal });
    ctl.abort();
    await expect(pending).rejects.toThrow();
  });
});

describe("the free model (Everloot free)", () => {
  const FREE_URL = "/api/chat/free/chat/completions";
  const many = (n: number, chars: number) => Array.from({ length: n }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", text: `${i}`.padEnd(chars, "x") }));

  test("runs the same loop through this site's proxy: no key, no extra headers, the free budget and only the tools it is given", async () => {
    const calls: string[] = [];
    const bodies: { model: string; max_tokens: number; tools: { function: { name: string } }[]; messages: { role: string; content: string | null }[] }[] = [];
    const headers: Record<string, string>[] = [];
    const send = vi.fn(async (_url: string, init: { body: string; headers: Record<string, string> }) => {
      bodies.push(JSON.parse(init.body)); headers.push(init.headers);
      return bodies.length === 1
        ? sse([{ model: "openai/gpt-oss-120b", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "search_knowledge", arguments: "{\"query\":\"Leeroy\"}" } }] } }] }])
        : sse([{ choices: [{ delta: { content: "A paladin." } }] }]);
    });
    const big = vi.fn(async (url: string) => { calls.push(url); return new Response(JSON.stringify({ text: HIT + "y".repeat(10_000) }), { status: 200 }); }) as unknown as typeof fetch;
    const r = await answerFree({ history: many(10, 9000), question: "who is leeroy\n\nMy note", tools: TOOLS, send: send as never, site: big }, "who is leeroy");
    expect(send.mock.calls[0][0]).toBe(FREE_URL);
    expect(headers[0]).toEqual({ "content-type": "application/json" });
    expect(bodies[0].max_tokens).toBe(FREE_BUDGET.maxTokens);
    expect(bodies[0].tools.map((t) => t.function.name)).toEqual(["search_knowledge"]);
    // The earlier turns: the last few, each cut to the budget, then the question as asked.
    const sent = bodies[0].messages;
    expect(sent.slice(1, -1)).toHaveLength(FREE_BUDGET.turns);
    for (const m of sent.slice(1, -1)) expect(m.content!.length).toBeLessThanOrEqual(FREE_BUDGET.chars);
    expect(sent.at(-1)).toEqual({ role: "user", content: "who is leeroy\n\nMy note" });
    // A tool's output goes back to the model cut to the budget too.
    expect(bodies[1].messages.at(-1)!.content!.length).toBe(FREE_BUDGET.chars);
    expect(r).toMatchObject({ text: "A paladin.", model: "openai/gpt-oss-120b", sources: [expect.stringContaining("Leeroy_Jenkins")] });
  });

  test("the free tools are Everloot chat tools, fewer than all of them, and never the account's own", () => {
    expect(FREE_TOOLS).toContain("answer_sources");
    for (const t of FREE_TOOLS) expect(CHAT_TOOLS as readonly string[]).toContain(t);
    expect(FREE_TOOLS.length).toBeLessThan(CHAT_TOOLS.length);
    expect(FREE_TOOLS as readonly string[]).not.toContain("my_builds");
    // "Which race for a Horde warlock?" is answered by class_races; the free model must have it.
    expect(FREE_TOOLS as readonly string[]).toContain("class_races");
  });

  test("loadTools can load just the free tools", async () => {
    const send = vi.fn(async (_url: string) => new Response(JSON.stringify({ title: "T", inputSchema: { type: "object", properties: {} } }), { status: 200 }));
    expect((await loadTools(send as never, false, FREE_TOOLS)).map((t) => t.name)).toEqual([...FREE_TOOLS]);
    expect(send).toHaveBeenCalledTimes(FREE_TOOLS.length);
  });

  test("at its limit (429) the answer is Everloot search, with one line saying why", async () => {
    const calls: string[] = [];
    const limited = vi.fn(async () => new Response(JSON.stringify({ error: { message: "The free model has reached its limit for now.", code: "free_chat_limit" } }), { status: 429 }));
    const r = await answerFree({ history: [], question: "who is leeroy\n\nMy note", tools: TOOLS, send: limited as never, site: site(calls) }, "who is leeroy");
    expect(limited).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["/api/tools/answer_sources?question=who+is+leeroy&limit=3"]);
    expect(r.model).toBeNull();
    expect(r.text.split("\n")[0]).toBe(FREE_FALLBACK);
    expect(r.text).toContain("Leeroy Jenkins is a valiant human paladin.");
    expect(r.sources).toHaveLength(1);
  });

  test("an empty free AI reply falls back to search with the original question and reports the lookup", async () => {
    const calls: string[] = [];
    const send = vi.fn(async () => sse([{ choices: [{ delta: {}, finish_reason: "stop" }] }]));
    const onProgress = vi.fn();
    const reply = await answerFree({ history: [], question: "Who is Leeroy?\n\nMy note", tools: TOOLS, send: send as never,
      site: site(calls), onProgress,
    }, "Who is Leeroy?");
    expect(calls).toEqual(["/api/tools/answer_sources?question=Who+is+Leeroy%3F&limit=3"]);
    expect(reply.text).toContain(FREE_FALLBACK);
    expect(reply.text).toContain("Leeroy Jenkins is a valiant human paladin");
    expect(onProgress).toHaveBeenCalledWith({ text: "", tool: "answer_sources" });
  });

  test("an unavailable or failing proxy falls back the same way; a stop by the player does not", async () => {
    for (const status of [404, 502, 503]) {
      const down = vi.fn(async () => new Response(JSON.stringify({ error: { message: "x" } }), { status }));
      const r = await answerFree({ history: [], question: "who is leeroy", tools: TOOLS, send: down as never, site: site([]) }, "who is leeroy");
      expect(r.text.startsWith(FREE_FALLBACK)).toBe(true);
    }
    const ctl = new AbortController();
    const hang = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))));
    const pending = answerFree({ history: [], question: "q", tools: TOOLS, send: hang as never, site: site([]), signal: ctl.signal }, "q");
    ctl.abort();
    await expect(pending).rejects.toThrow();
  });

  test("the reply names the provider that wrote it, from the proxy's header; another provider's header is ignored", async () => {
    let n = 0;
    const send = vi.fn(async () => {
      const res = n++ === 0
        ? sse([{ model: "openai/gpt-oss-120b", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "search_knowledge", arguments: "{\"query\":\"Leeroy\"}" } }] } }] }])
        : sse([{ model: "@cf/openai/gpt-oss-20b", choices: [{ delta: { content: "A paladin." } }] }]);
      res.headers.set("x-everloot-provider", n === 1 ? "Groq" : "Cloudflare");
      return res;
    });
    const r = await answerFree({ history: [], question: "who is leeroy", tools: TOOLS, send: send as never, site: site([]) }, "who is leeroy");
    expect(r.model).toBe("@cf/openai/gpt-oss-20b (Cloudflare)");
    const own = vi.fn(async () => { const res = sse([{ model: "m1", choices: [{ delta: { content: "Hi." } }] }]); res.headers.set("x-everloot-provider", "Spoofed"); return res; });
    expect((await answer({ provider: chatProvider("openrouter")!, model: "m", key: "k", history: [], question: "q", tools: TOOLS, send: own as never, site: site([]) })).model).toBe("m1");
  });

  test("errors from the proxy are labelled with its name, since it has no host of its own", async () => {
    const http = vi.fn(async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status: 401 }));
    await expect(answer({ provider: FREE_PROVIDER, model: "m", key: "", history: [], question: "q", tools: TOOLS, send: http as never, site: site([]) }))
      .rejects.toThrow("Everloot (free): HTTP 401, nope");
  });
});

const auberdine = "Auberdine: destination flight master in Darkshore, listed for Alliance. Use this point if unlocked.";
const refuge = "Marshal's Refuge: destination flight master in Un'Goro Crater, listed for Alliance. Use this point if unlocked.";
const crossroads = "The Crossroads: destination flight master in The Barrens, listed for Horde. Use this point if unlocked.";

test.each([
  ["fr", auberdine, "Où est le point de vol d\u2019Auberdine ?", "Le point de vol d\u2019Auberdine est pour l\u2019Alliance."],
  ["fr", auberdine, "Parle-moi du point de vol d'Auberdine.", "Le point de vol d'Auberdine est à Darkshore."],
  ["en", crossroads, "Where is the crossroads flight point?", "The flight point at the Crossroads is for the Horde."],
  ["en", refuge, "Tell me about the Marshal\u2019s Refuge flight point.", "The Marshal\u2019s Refuge flight point is in Un\u2019Goro Crater."],
  ["en", crossroads, "Is there a flight point in The Crossroads?", "The Crossroads flight point is in the Barrens."],
] as const)("keeps the label on a faction follow-up about the checked flight point (%s): %s %s", async (language, claim, first, draft) => {
  const { faction, label } = lakeshireFollowUp[language];
  expect((await contextualFlight(faction, first, "?", draft, destinationFixture(claim))).text).toBe(`**${label}.**\n\n${draft}`);
});

test.each([
  ["en", "lakeshire: flight point in theramore"],
  ["en", "Is the Lakeshire flight point just outside Booty Bay?"],
  ["es", "¿El punto de vuelo de Lakeshire está a las afueras de Booty Bay?"],
  ["fr", "Le point de vol de Lakeshire est au port de Menethil ?"],
] as const)("does not label a faction follow-up when the earlier place is unclear (%s): %s", async (language, first) => {
  const { faction, point } = lakeshireFollowUp[language];
  expect((await contextualFlight(faction, first, "?", point)).text).toBe(point);
});
