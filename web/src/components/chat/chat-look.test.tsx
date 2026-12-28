import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ChatSuggestions, ChatWelcome, WELCOME } from "./ChatWelcome";
import { AssistantMessage, pageKind } from "./Message";
import { searchOnly } from "@/lib/chat/agent";
import { NO_RECORDED_ANSWER_ES } from "@/lib/chat/evidence";
import { itemQuery } from "@/lib/chat/items";
import { composerSuggestion } from "@/lib/chat/follow-ups";

const ICON = "https://assets.everloot.app/b/icons/warrior.webp";

test("the empty chat welcomes with a heading, a decorative Glint and four named suggestions", () => {
  const html = renderToStaticMarkup(<><ChatWelcome /><ChatSuggestions disabled={false} onAsk={() => {}} /></>);
  expect(html).toMatch(/<h2 [^>]*>Ask about WoW: Forever<\/h2>/);
  expect(html).toMatch(/<svg[^>]*data-glint[^>]*aria-hidden="true"/);
  const suggestions = [...html.matchAll(/<button type="button"[^>]*>([\s\S]*?)<\/button>/g)];
  expect(suggestions).toHaveLength(WELCOME.length);
  // The concise action label names the suggestion. The title shows the full question on hover.
  for (const [i, c] of suggestions.entries()) {
    let name = c[1];
    for (let prev = ""; prev !== name;) { prev = name; name = name.replace(/<[^>]*>/g, ""); }
    expect(name).toBe(WELCOME[i].label);
    expect(c[0]).toContain(`title="${WELCOME[i].text}"`);
  }
});

test("no starting question asks where an item drops, which the public data cannot answer yet, or opens an item card", () => {
  for (const { text } of WELCOME) {
    expect(text).not.toMatch(/drops?/i);
    expect(itemQuery(text), text).toBeNull();
  }
  // Everloot holds no agreed position for Hogger (npc_page 448, 11/27), so "Where is Hogger?" answered with lore only;
  // the Deadmines' entrance zone is in the game files, with a link to the instance page.
  expect(WELCOME.map((s) => s.text)).toContain("Where is the Deadmines entrance?");
  expect(WELCOME.map((s) => s.text)).not.toContain("Where is Hogger?");
});

test("a suggestion shows the game icon when the page has one, and the drawn glyph without it", () => {
  const withIcon = renderToStaticMarkup(<ChatSuggestions icons={{ warrior: ICON }} disabled={false} onAsk={() => {}} />);
  expect(withIcon).toContain(`src="${ICON}"`);
  expect(withIcon.match(/data-game-icon/g)).toHaveLength(1);
  const without = renderToStaticMarkup(<ChatSuggestions disabled={false} onAsk={() => {}} />);
  expect(without).not.toContain("data-game-icon");
});

test("an answer's pages are source cards that say what each page is; cited sources say they open a new tab", () => {
  const html = renderToStaticMarkup(
    <AssistantMessage m={{
      role: "assistant", text: "Humanoids drop it.", at: "", model: "m", steps: [],
      pages: ["https://everloot.app/database/item/2589", "https://everloot.app/database/npcs/1"],
      sources: ["https://warcraft.wiki.gg/wiki/Linen_Cloth (CC-BY-SA-4.0, retrieved 2023-11-13)"],
    }} />,
  );
  expect(html).toMatch(/<details[^>]*><summary[^>]*><span[^>]*>Sources \(3\)<\/span>/);
  const list = html.match(/<ul aria-label="Sources"[\s\S]*?<\/ul>/)?.[0] ?? "";
  expect(list).toMatch(/<a href="https:\/\/everloot.app\/database\/item\/2589"[^>]*><span[^>]*>Item<\/span> <span[^>]*>\/database\/item\/2589<\/span>/);
  expect(list).toContain(">NPC<");
  expect(list).toMatch(/target="_blank" rel="noopener noreferrer"[^>]*><span[^>]*>Cited<span class="sr-only"> \(opens in a new tab\)<\/span>/);
});

test.each([
  ["What level is the blacksmith of Villaeste now?", "Related sources", "Everloot&#x27;s data has no recorded answer to that yet"],
  ["¿Qué nivel tiene actualmente el herrero de Villaeste?", "Fuentes relacionadas", "Los datos de Everloot aún no registran una respuesta"],
])("%s presents the archive as a related source in the question's language", async (question, heading, notice) => {
  const reply = await searchOnly(question, async () => Response.json({ text: [
    "answer_sources has no permitted evidence for the requested level.",
    "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] The Villaeste blacksmith was level 28.",
    "  Source: https://everloot.app/lore/synthetic-blacksmith (CC BY-SA 4.0, as of 2023-11-13)",
    "  More: https://everloot.app/lore/synthetic-blacksmith",
  ].join("\n") }));
  const html = renderToStaticMarkup(<AssistantMessage m={{ role: "assistant", at: "", ...reply }} />);
  expect(html).toContain(notice);
  expect(html).toContain("Warcraft Wiki 2023");
  expect(html).toContain(`href="https://everloot.app/lore/synthetic-blacksmith"`);
  expect(html).toContain(`${heading} (1)`);
  expect(html).toContain(`aria-label="${heading}"`);
  expect(html).not.toContain("From Everloot");
});

test("a saved Spanish gap still labels both archive links as related", () => {
  const html = renderToStaticMarkup(<AssistantMessage m={{
    role: "assistant", at: "", model: null, steps: [], sources: [],
    pages: ["https://everloot.app/lore/synthetic-blacksmith", "https://everloot.app/lore/synthetic-village"],
    text: `${NO_RECORDED_ANSWER_ES}\n- **Warcraft Wiki 2023, puede diferir de WoW: Forever:** The Villaeste blacksmith was level 28.`,
  }} />);
  expect(html).toContain("Fuentes relacionadas (2)");
  expect(html).toContain('aria-label="Fuentes relacionadas"');
  expect(html).not.toContain("From Everloot");
});

test("a Spanish model reply localizes sources and actions without changing its links", () => {
  const html = renderToStaticMarkup(<AssistantMessage spanish onSave={() => {}} m={{
    role: "assistant", at: "", text: "Lakeshire tiene un punto de vuelo.", model: "m", steps: [{ tool: "answer_sources", input: "", chars: 0 }],
    pages: ["https://everloot.app/map?zone=1433"], sources: ["https://example.test/spanish-source"],
  }} />);
  expect(html).toContain("Fuentes (2)");
  expect(html).toContain('aria-label="Fuentes"');
  expect(html).toContain("De Everloot");
  expect(html).toContain("Cita");
  expect(html).toContain("se abre en otra pestaña");
  expect(html).toContain("1 consulta");
  expect(html).toContain("Copiar");
  expect(html).toContain("Guardar en el proyecto");
  expect(html).toContain('href="https://example.test/spanish-source"');
});

test("a contextual Spanish suggestion names the NPC resolved by the lookup", () => {
  const reply = {
    role: "assistant" as const, at: "", model: null, pages: [], sources: [],
    text: `${NO_RECORDED_ANSWER_ES}\n- **Warcraft Wiki 2023, puede diferir de WoW: Forever:** Hogger.`,
    steps: [{ tool: "answer_sources", input: '{"question":"What level is Hogger now?"}', chars: 0 }],
  };
  expect(composerSuggestion(reply, "¿De qué nivel es ahora?")).toEqual({ text: "¿Qué dice la Warcraft Wiki de 2023 sobre Hogger?", spanish: true });
  expect(composerSuggestion({ ...reply, steps: [] }, "¿De qué nivel es ahora?")).toBeUndefined();
});

test("a Spanish source-only answer keeps an unconfirmed game-file level distinct from the archive claim", async () => {
  const reply = await searchOnly("¿Qué nivel tiene el herrero de Villaeste según los archivos del juego?", async () => Response.json({ text: [
    "- [game files, found in game files and unconfirmed] Herrero de Villaeste: nivel 11.",
    "  Source: https://everloot.app/database/npcs/800011 (build 1.60.1.71346)",
    "  More: https://everloot.app/database/npcs/800011",
    "- [lore (Warcraft Wiki 2023, may differ in WoW: Forever)] The Villaeste blacksmith was level 28.",
    "  Source: https://everloot.app/lore/synthetic-blacksmith (CC BY-SA 4.0, as of 2023-11-13)",
    "  More: https://everloot.app/lore/synthetic-blacksmith",
  ].join("\n") }));
  const html = renderToStaticMarkup(<AssistantMessage m={{ role: "assistant", at: "", ...reply }} />);
  expect(html).toMatch(/Archivos del juego, sin confirmar:[\s\S]*nivel 11[\s\S]*Warcraft Wiki 2023, puede diferir de WoW: Forever:[\s\S]*level 28/);
  expect(html).toContain("Sources (2)");
  expect(html).not.toContain("Fuentes relacionadas");
  expect(reply.pages).toEqual(["https://everloot.app/database/npcs/800011", "https://everloot.app/lore/synthetic-blacksmith"]);
});

test("an answer without a model draws the lookup's pieces as a list, not as Markdown bullets", () => {
  const html = renderToStaticMarkup(
    <AssistantMessage m={{
      role: "assistant", at: "", model: null, steps: [], sources: [], pages: ["https://everloot.app/database/items/2589"],
      text: [
        "Everloot has no recorded answer to that yet.",
        "- [game files, build 1.60.1] Linen Cloth is a trade good.",
        "  Source: https://everloot.app/database/items/2589",
        "- [observed] Humanoids drop it.",
      ].join("\n"),
    }} />,
  );
  expect(html).not.toMatch(/(?:^|>|\n)- \[/);
  expect(html).toMatch(/<ul[^>]*><li>\[game files, build 1\.60\.1\] Linen Cloth is a trade good\.<\/li><li>\[observed\] Humanoids drop it\.<\/li><\/ul>/);
  expect(html).toMatch(/<p><span>Everloot has no recorded answer to that yet\.<\/span><\/p><ul/);
  // The Source and More lines still become the source cards below, not lines of the answer.
  expect(html).not.toContain("Source: https://");
});

test("a page's kind comes from its path", () => {
  expect(pageKind("/database/items/2589")).toBe("Item");
  expect(pageKind("/database/quest/12")).toBe("Quest");
  expect(pageKind("/lore/thrall")).toBe("Lore");
  expect(pageKind("/changes")).toBe("Change");
  expect(pageKind("/about")).toBe("Page");
});
