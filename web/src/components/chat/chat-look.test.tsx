import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ChatSuggestions, ChatWelcome, WELCOME } from "./ChatWelcome";
import { AssistantMessage, pageKind } from "./Message";
import { itemQuery } from "@/lib/chat/items";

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
  "Everloot's data has no recorded answer to that yet. Related pages:",
  "Los datos de Everloot aún no registran una respuesta a esa pregunta. Páginas relacionadas:",
])("an unrecorded answer presents the archive as a related source", (notice) => {
  const html = renderToStaticMarkup(<AssistantMessage m={{
    role: "assistant", at: "", model: null, steps: [], sources: [], pages: ["https://everloot.app/lore/tallowfang"],
    text: `Search fallback.\n\n${notice}\n- **Warcraft Wiki 2023:** Tallowfang was a level 28 creature.`,
  }} />);
  expect(html).toContain("Related sources (1)");
  expect(html).toContain('aria-label="Related sources"');
  expect(html).not.toContain("From Everloot");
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
