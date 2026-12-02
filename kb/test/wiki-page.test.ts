import { describe, expect, test } from "vitest";
import { badTokensIn, inlineText, parseInline, parsePage, wikiLinkTarget } from "../src/wiki/page.js";

describe("parseInline", () => {
  test("splits text, entity tokens and wiki links", () => {
    expect(parseInline("Take {item:2589} to {npc:448} in {zone:1436}, see [[deadmines]].")).toEqual([
      { kind: "text", text: "Take " },
      { kind: "entity", entity: "item", id: 2589 },
      { kind: "text", text: " to " },
      { kind: "entity", entity: "npc", id: 448 },
      { kind: "text", text: " in " },
      { kind: "entity", entity: "zone", id: 1436 },
      { kind: "text", text: ", see " },
      { kind: "link", slug: "deadmines" },
      { kind: "text", text: "." },
    ]);
  });

  test("reads quest and faction tokens", () => {
    expect(parseInline("{quest:176}{faction:72}")).toEqual([{ kind: "entity", entity: "quest", id: 176 }, { kind: "entity", entity: "faction", id: 72 }]);
  });

  test("leaves malformed tokens as text", () => {
    expect(parseInline("{item:abc} [[Bad Slug]]")).toEqual([{ kind: "text", text: "{item:abc} [[Bad Slug]]" }]);
  });

  test("inlineText counts each token as one word", () => {
    expect(inlineText(parseInline("Go to {zone:1436} and [[deadmines]]."))).toBe("Go to X and X.");
  });
});

describe("badTokensIn", () => {
  test("finds braces and double brackets that are not valid tokens", () => {
    expect(badTokensIn("{item:abc} {spell:5} {item:} {item:0} [[Bad Slug]] [[ok-slug]] {npc:448}")).toEqual(["{item:abc}", "{spell:5}", "{item:}", "{item:0}", "[[Bad Slug]]"]);
  });

  test("plain prose has none", () => {
    expect(badTokensIn("The Deadmines lie under Westfall.")).toEqual([]);
  });
});

describe("wikiLinkTarget", () => {
  test("names the page a link into the wiki points at, with a trailing slash, query or fragment, or written out in full", () => {
    for (const href of ["/wiki/deadmines", "/wiki/deadmines/", "/wiki/deadmines?from=westfall", "/wiki/deadmines#history", "/wiki/deadmines/#history",
      "https://everloot.app/wiki/deadmines", "https://www.everloot.app/wiki/deadmines?from=westfall", "//everloot.app/wiki/deadmines"]) {
      expect(wikiLinkTarget(href)).toBe("deadmines");
    }
  });

  test("names the same page through a game version's prefix, which shows the page the unprefixed address does", () => {
    for (const href of ["/beta/wiki/deadmines", "/beta/wiki/deadmines/", "/beta/wiki/deadmines?from=westfall", "/beta/wiki/deadmines#history", "/ptr/wiki/deadmines",
      "https://everloot.app/beta/wiki/deadmines", "https://www.everloot.app/ptr/wiki/deadmines?from=westfall#history"]) {
      expect(wikiLinkTarget(href), href).toBe("deadmines");
    }
    // A path that only starts with a prefix's letters is no prefix, and a prefix on another site is that site's.
    for (const href of ["/betamax/wiki/deadmines", "/beta", "/beta/wiki", "https://warcraft.wiki.gg/beta/wiki/deadmines"]) expect(wikiLinkTarget(href), href).toBeNull();
  });

  test("knows the site's own address as a browser does: the host in any case, the default port written or not", () => {
    for (const href of ["https://EVERLOOT.APP/wiki/deadmines#history", "https://everloot.app:443/wiki/deadmines?from=westfall", "https://EVERLOOT.APP:443/wiki/deadmines/",
      "https://WWW.Everloot.App:443/wiki/deadmines#history", "//EVERLOOT.APP:443/wiki/deadmines"]) {
      expect(wikiLinkTarget(href)).toBe("deadmines");
    }
  });

  test("reads the path as a browser does, so a dot segment or a backslash cannot hide the page", () => {
    for (const href of ["/wiki/x/../deadmines", "/wiki\\deadmines", "https://EVERLOOT.APP/wiki/./deadmines"]) expect(wikiLinkTarget(href)).toBe("deadmines");
  });

  test("keeps any other page part as written, so it names no page", () => {
    expect(wikiLinkTarget("/wiki/Deadmines")).toBe("Deadmines");
    expect(wikiLinkTarget("/wiki/deadmines/extra")).toBe("deadmines/extra");
    expect(wikiLinkTarget("/wiki/dead%2Dmines")).toBe("dead%2Dmines");
  });

  test("is null for the hub, other paths on the site and other sites", () => {
    for (const href of ["/wiki", "/wiki/", "/wiki?q=dead", "/wiki#recent", "/wikis/deadmines", "/database/zones/1436-westfall",
      "https://warcraft.wiki.gg/wiki/Deadmines", "https://worldofwarcraft.blizzard.com/en-us/news/1", "https://everloot.app.example.com/wiki/deadmines",
      "https://everloot.app:8443/wiki/deadmines", "https://everloot-git-feat.vercel.app/wiki/deadmines"]) {
      expect(wikiLinkTarget(href)).toBeNull();
    }
  });
});

describe("parsePage", () => {
  const source = [
    "---",
    "id: 1",
    "slug: deadmines",
    "---",
    "",
    "## Overview",
    "",
    "First line of a paragraph",
    "continues here with {zone:1436}.",
    "> Blizzard's words, quoted.",
    "",
    "- one item with [[westfall]]",
    "  wrapped onto a second line",
    "- another item",
    "",
    "### A subsection",
    "Bad {item:x} token.",
  ].join("\r\n");

  test("parses the front matter as YAML and the body into blocks with file line numbers", () => {
    const page = parsePage(source);
    expect(page.data).toEqual({ id: 1, slug: "deadmines" });
    expect(page.bodyLine).toBe(5);
    expect(page.blocks.map((b) => [b.type, b.line])).toEqual([["heading", 6], ["paragraph", 8], ["quote", 10], ["list", 12], ["heading", 16], ["paragraph", 17]]);
    const [h2, para, quote, list, h3] = page.blocks;
    expect(h2).toMatchObject({ type: "heading", level: 2, text: "Overview" });
    expect(h3).toMatchObject({ type: "heading", level: 3, text: "A subsection" });
    expect(para).toMatchObject({ inline: [{ kind: "text", text: "First line of a paragraph continues here with " }, { kind: "entity", entity: "zone", id: 1436 }, { kind: "text", text: "." }] });
    expect(quote).toMatchObject({ inline: [{ kind: "text", text: "Blizzard's words, quoted." }] });
    expect(list).toMatchObject({ items: [[{ kind: "text", text: "one item with " }, { kind: "link", slug: "westfall" }, { kind: "text", text: " wrapped onto a second line" }], [{ kind: "text", text: "another item" }]] });
    expect(page.badTokens).toEqual([{ text: "{item:x}", line: 17 }]);
  });

  test("a page without front matter is refused", () => {
    expect(() => parsePage("## Overview\n\nText.")).toThrow(/front matter/);
  });
});

describe("tables", () => {
  const FM = "---\nid: 1\n---\n";
  const parse = (body: string) => parsePage(FM + body);

  test("a pipe table is a header, data rows and an optional Table: caption, with tokens in the cells", () => {
    const page = parse([
      "Intro.",
      "",
      "| Zone | Drop rate | Item |",
      "|---|:---:|---:|",
      "| [[westfall]] | 12% | {item:2589} |",
      "| Deadmines | **5%** | a [guide](/guides/x) |",
      "Table: Drop rates, as seen in testing",
      "",
      "After.",
    ].join("\n"));
    expect(page.badTables).toEqual([]);
    expect(page.blocks.map((b) => [b.type, b.line])).toEqual([["paragraph", 4], ["table", 6], ["paragraph", 12]]);
    const table = page.blocks[1];
    if (table.type !== "table") throw new Error("expected a table");
    expect(table.header.map((c) => inlineText(c))).toEqual(["Zone", "Drop rate", "Item"]);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0][0]).toEqual([{ kind: "link", slug: "westfall" }]);
    expect(table.rows[0][2]).toEqual([{ kind: "entity", entity: "item", id: 2589 }]);
    expect(table.rows[1][1]).toEqual([{ kind: "text", text: "**5%**" }]);
    expect(table.caption).toEqual([{ kind: "text", text: "Drop rates, as seen in testing" }]);
  });

  test("the caption is the Table: line directly under the last row, and edge pipes are optional", () => {
    const page = parse("Zone | Rate\n--- | ---\nWestfall | 5%\nTable: Caption on the next line");
    expect(page.badTables).toEqual([]);
    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0]).toMatchObject({ type: "table", caption: [{ kind: "text", text: "Caption on the next line" }] });
  });

  test("a Table: line after a blank line is a following paragraph, not a caption", () => {
    const page = parse("| A |\n|---|\n| 1 |\n\nTable: Not a caption");
    expect(page.badTables).toEqual([]);
    expect(page.blocks.map((b) => b.type)).toEqual(["table", "paragraph"]);
    expect("caption" in page.blocks[0]).toBe(false);
    expect(page.blocks[1]).toMatchObject({ type: "paragraph", inline: [{ kind: "text", text: "Table: Not a caption" }] });
  });

  test("a table without a caption has none, and \\| is a literal pipe in a cell", () => {
    const page = parse("| A | B |\n|---|---|\n| a \\| b | c |");
    expect(page.badTables).toEqual([]);
    const table = page.blocks[0];
    if (table.type !== "table") throw new Error("expected a table");
    expect("caption" in table).toBe(false);
    expect(table.rows[0].map((c) => inlineText(c))).toEqual(["a | b", "c"]);
  });

  test("a pipe row straight under a paragraph starts a table instead of joining the paragraph", () => {
    const page = parse("Drop rates:\n| A | B |\n|---|---|\n| 1 | 2 |");
    expect(page.blocks.map((b) => b.type)).toEqual(["paragraph", "table"]);
  });

  test("a sentence with a pipe in it is still a paragraph", () => {
    const page = parse("Use this | or that, as you like.\n\nA second one || with two.");
    expect(page.blocks.map((b) => b.type)).toEqual(["paragraph", "paragraph"]);
    expect(page.badTables).toEqual([]);
  });

  test("a malformed table is reported with its line and draws no block", () => {
    const noSeparator = parse("Text.\n\n| A | B |\n| 1 | 2 |");
    expect(noSeparator.blocks.map((b) => b.type)).toEqual(["paragraph"]);
    expect(noSeparator.badTables).toEqual([{ message: expect.stringContaining("separator line"), line: 6 }]);
    expect(parse("| A | B |\n|---|---|\n| 1 | 2 | 3 |").badTables[0].message).toContain("row 1 has 3 cells; the header has 2");
    expect(parse("| A | B |\n|---|---|\n| 1 | 2 |\n| 3 |").badTables[0].message).toContain("row 2 has 1 cells; the header has 2");
    expect(parse("| A | B |\n|---|").badTables[0].message).toContain("the separator line has 1 columns; the header has 2");
    expect(parse("| A | B |\n|---|---|").badTables[0].message).toContain("at least one data row");
    expect(parse("| A |").badTables[0].message).toContain("header row");
    expect(parse("| A |  |\n|---|---|\n| 1 | 2 |").badTables[0].message).toContain("header cells cannot be empty");
    expect(parse("| A |\n|---|\n| 1 |\nTable:").badTables[0].message).toContain("caption is empty");
  });

  test("a page without tables parses as before", () => {
    const page = parse("Plain text.\n\n- a | b\n- c\n");
    expect(page.badTables).toEqual([]);
    expect(page.blocks.map((b) => b.type)).toEqual(["paragraph", "list"]);
  });
});
