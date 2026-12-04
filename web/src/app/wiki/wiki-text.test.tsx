import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { WikiPage } from "@/lib/wiki";
import { parsePage } from "@kb/wiki/page";
import { InlineText, WikiBlock, type TextContext } from "./wiki-text";

vi.mock("next/link", () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));

// Wiki and news bodies draw their text here. Only "deadmines" is published; "stockades" is a draft.
const ctx: TextContext = { tokens: new Map(), pages: (slug) => (slug === "deadmines" ? ({ slug, title: "The Deadmines" } as WikiPage) : null) };
const draw = (href: string) => renderToStaticMarkup(<InlineText inline={[{ kind: "text", text: `Read [the page](${href}).` }]} ctx={ctx} />);

test("a link to a draft through a game version's prefix stays words, in every written form", () => {
  for (const href of ["/beta/wiki/stockades", "/beta/wiki/stockades?from=news", "/beta/wiki/stockades#bosses", "/ptr/wiki/stockades",
    "https://everloot.app/beta/wiki/stockades", "https://www.everloot.app/ptr/wiki/stockades?from=news#bosses"]) {
    expect(draw(href), href).toBe("Read the page.");
  }
});

test("a published page through a prefix stays a link, and other sites and prefix-like paths are drawn as before", () => {
  expect(draw("/beta/wiki/deadmines#history")).toBe('Read <a href="/beta/wiki/deadmines#history">the page</a>.');
  expect(draw("https://everloot.app/ptr/wiki/deadmines")).toBe('Read <a href="https://everloot.app/ptr/wiki/deadmines" rel="noopener">the page</a>.');
  expect(draw("https://warcraft.wiki.gg/beta/wiki/stockades")).toBe('Read <a href="https://warcraft.wiki.gg/beta/wiki/stockades" rel="noopener">the page</a>.');
  expect(draw("/betamax/wiki/stockades")).toBe('Read <a href="/betamax/wiki/stockades">the page</a>.');
});

// A table in a post or page body: real table markup, a scroll wrapper, and the same inline tokens as a paragraph.
const tableCtx: TextContext = {
  tokens: new Map([["item:2589", { name: "Linen Cloth", href: "/database/items/2589" }]]),
  pages: (slug) => (slug === "deadmines" ? ({ slug, title: "The Deadmines" } as WikiPage) : null),
};
const drawBody = (body: string, context = tableCtx) => renderToStaticMarkup(<>{parsePage(`---\nid: 1\n---\n${body}`).blocks.map((block, i) => <WikiBlock key={i} block={block} ctx={context} />)}</>);

test("items with presentation data get an icon and quality color while retaining authored link text", () => {
  const html = drawBody("{item:2589} and [pieces of cloth](/database/items/2589).", {
    ...tableCtx,
    tokens: new Map([["item:2589", { name: "Linen Cloth", href: "/database/items/2589", icon: "/icons/cloth.webp", quality: "common" }]]),
  });
  const links = html.match(/<a href="\/database\/items\/2589"[^>]*>.*?<\/a>/g) ?? [];
  expect(links).toHaveLength(2);
  for (const link of links) {
    expect(link).toContain("text-q-common");
    expect(link).toContain('src="/icons/cloth.webp" alt=""');
  }
  expect(links[0]).toContain("Linen Cloth");
  expect(links[1]).toContain("pieces of cloth");
});

test("a news table plots only the exact percentage in a rate column", () => {
  const html = drawBody("| Item | Catches | Share | 95% range |\n|---|---|---|---|\n| Fish | 7 each | 2% | 1–4% |\n| Chest | 1 |  |  |", { ...tableCtx, newsTables: true });
  expect(html).toContain("7 each");
  expect(html).toContain("1–4%");
  expect(html.match(/style="width:[^"]+"/g)).toEqual(['style="width:2%"']);
});

test("a table draws as a real table with column headers, a body and a caption, inside a sideways scroller", () => {
  const html = drawBody("| Mob | Drop rate |\n|---|---|\n| Defias | {item:2589} |\n| Cruel | [[deadmines]] |\nTable: Drop rates **seen** in testing");
  expect(html.match(/<table\b/g)).toHaveLength(1);
  expect(html).toMatch(/^<div data-wiki-table="true" role="region" aria-label="Drop rates seen in testing" tabindex="0" class="[^"]*overflow-x-auto[^"]*">/);
  expect(html).toMatch(/<caption class="[^"]*">Drop rates <strong>seen<\/strong> in testing<\/caption><thead>/);
  expect(html).toContain('<thead><tr><th scope="col" class="');
  expect(html.match(/<th scope="col"/g)).toHaveLength(2);
  expect(html).toMatch(/<\/thead><tbody><tr><td class="[^"]*">Defias<\/td>/);
  expect(html.match(/<tr>/g)).toHaveLength(3);
  // Tokens in cells draw as they do in a paragraph.
  expect(html).toContain('<a href="/database/items/2589">Linen Cloth</a>');
  expect(html).toContain('<a href="/wiki/deadmines">The Deadmines</a>');
});

test("a table without a caption has no <caption> and a plain region label", () => {
  const html = drawBody("| A | B |\n|---|---|\n| 1 | 2 |");
  expect(html).not.toContain("<caption");
  expect(html).toContain('aria-label="Table"');
});

test("a malformed table draws nothing, and the text around it is untouched", () => {
  const html = drawBody("Before.\n\n| A | B |\n| 1 | 2 |\n\nAfter.");
  expect(html).toBe("<p>Before.</p><p>After.</p>");
});

test("tips and notes keep their links and draw with labels, while quotations stay blockquotes", () => {
  const html = drawBody("> [!TIP] [Open the map](/map).\n\n> [!NOTE] This counts once.\n\n> A quotation.");
  expect(html).toMatch(/role="note" aria-label="Tip"[^]*href="\/map"/);
  expect(html).toMatch(/role="note" aria-label="Note"[^]*This counts once/);
  expect(html).toMatch(/<blockquote[^>]+>A quotation\.<\/blockquote>/);
  expect(html).not.toMatch(/\[!(TIP|NOTE)\]/);
});
