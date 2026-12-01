import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { checkNews, MIN_POST_WORDS, postWords, type NewsCheckContext, type NewsFile } from "../src/news/check.js";
import { figureSize, publishedWikiSlugs, readNewsPosts } from "../src/news/data.js";
import { loadPrivatePathPattern } from "../src/wiki/data.js";
import { parsePost, PostFrontMatter, publishInstant } from "../src/news/post.js";

const ctx: NewsCheckContext = { wikiPages: new Set(["deadmines"]), privatePaths: loadPrivatePathPattern() };

const PROSE = Array.from({ length: MIN_POST_WORDS }, (_, i) => ["stone", "river", "road", "hill", "mine"][i % 5]).join(" ");

const FRONT = `---
slug: launch-week
title: Launch week on Everloot
summary: "What the site does for players in the first week of WoW: Forever."
author: Everloot team
published: 2026-10-24
tags: [site]
sources: []
status: published
---`;

const file = (source: string, path = "news/launch-week.md"): NewsFile => ({ path, source });
const messages = (files: NewsFile[], c = ctx) => checkNews(files, c).problems.map((p) => p.message);

test("hero alt preserves the full weekly description and accepts up to 500 characters", () => {
  const weekly = readNewsPosts().find((f) => f.path.includes("wow-weekly-forever-name-reservations"))!;
  const data = PostFrontMatter.parse(parsePost(weekly.source).data);
  const hero = data.hero!;
  expect(hero.alt).toHaveLength(203);
  expect(PostFrontMatter.parse(data).hero?.alt).toBe(hero.alt);
  for (const length of [203, 499, 500]) {
    expect(PostFrontMatter.safeParse({ ...data, hero: { ...hero, alt: "a".repeat(length) } }).success).toBe(true);
  }
  for (const alt of ["", " ", "a".repeat(501)]) {
    expect(PostFrontMatter.safeParse({ ...data, hero: { ...hero, alt } }).success).toBe(false);
  }
});

test("a well-formed published post passes", () => {
  const result = checkNews([file(`${FRONT}\n\n${PROSE}\n\nSee [[deadmines]] and {item:2589}.\n`)], ctx);
  expect(result.problems).toEqual([]);
  expect(result.posts[0].fm.tags).toEqual(["site"]);
});

test("the slug must match the file name and be unique", () => {
  expect(messages([file(`${FRONT}\n\n${PROSE}`, "news/other.md")])).toEqual([expect.stringContaining('slug "launch-week" must match the file name (other.md)')]);
  expect(messages([file(`${FRONT}\n\n${PROSE}`), file(`${FRONT}\n\n${PROSE}`, "news/launch-week.md")])).toContainEqual(expect.stringContaining("already used by"));
});

test("a published post needs enough prose and no # heading", () => {
  expect(messages([file(`${FRONT}\n\nShort.`)])).toContainEqual(expect.stringContaining(`at least ${MIN_POST_WORDS} words`));
  expect(messages([file(`${FRONT}\n\n> ${PROSE}`)])).toContainEqual(expect.stringContaining("words of its own prose; this one has 0"));
  expect(messages([file(`${FRONT}\n\n# Title again\n\n${PROSE}`)])).toContainEqual(expect.stringContaining("no # heading"));
  // A draft may be dated ahead and may be short: it is not shown.
  expect(messages([file(`${FRONT.replace("2026-10-24", "2026-11-01").replace("status: published", "status: draft")}\n\nShort.`)])).toEqual([]);
});

test("a published post may be dated in the future: it is held back by the site, not refused by the check", () => {
  for (const date of ["2026-11-01", "2099-12-31"]) {
    expect(messages([file(`${FRONT.replace("2026-10-24", date)}\n\n${PROSE}`)])).toEqual([]);
  }
});

test("a malformed or impossible published date is still refused", () => {
  for (const date of ["2026-1-5", "11/01/2026", "2026-11-01T16:30:00Z", "tomorrow", "2026-13-01", "2026-02-31", "2026-02-29"]) {
    expect(messages([file(`${FRONT.replace("2026-10-24", `"${date}"`)}\n\n${PROSE}`)]), date).toContainEqual(expect.stringContaining("front matter published"));
  }
  expect(messages([file(`${FRONT.replace("2026-10-24", "2028-02-29")}\n\n${PROSE}`)])).toEqual([]);
});

test("a date-only published value goes live at 16:30 UTC, 9:30 AM in Arizona", () => {
  expect(new Date(publishInstant("2026-12-02")).toISOString()).toBe("2026-12-02T16:30:00.000Z");
  // Phoenix is UTC-7 all year, so 16:30 UTC is 09:30 there in winter and in summer.
  for (const day of ["2026-12-02", "2026-07-02"]) {
    const phoenix = new Date(publishInstant(day)).toLocaleTimeString("en-US", { timeZone: "America/Phoenix", hour: "2-digit", minute: "2-digit", hour12: false });
    expect(phoenix).toBe("09:30");
  }
});

test("links and tokens are checked", () => {
  expect(messages([file(`${FRONT}\n\n${PROSE} [[not-a-page]]`)])).toContainEqual(expect.stringContaining("[[not-a-page]] links to a wiki page that is not published"));
  expect(messages([file(`${FRONT}\n\n${PROSE} {spell:5}`)])).toContainEqual(expect.stringContaining('"{spell:5}" is not a token'));
});

test("updated cannot be before published, and AI credits are refused", () => {
  expect(messages([file(`${FRONT.replace("tags: [site]", "tags: [site]\nupdated: 2026-10-01")}\n\n${PROSE}`)])).toContainEqual(expect.stringContaining("updated (2026-10-01) is before published"));
  expect(messages([file(`${FRONT}\n\n${PROSE} Generated with ChatGPT.`)])).toContainEqual(expect.stringContaining("credits an AI tool"));
});

test("a file without front matter is one problem", () => {
  expect(messages([file("Just words.")])).toEqual(["the page must start with front matter between --- lines"]);
});

test("the committed posts pass, and a folder's README is not a post", () => {
  const dir = mkdtempSync(join(tmpdir(), "news-"));
  writeFileSync(join(dir, "README.md"), "# not a post");
  writeFileSync(join(dir, "launch-week.md"), `${FRONT}\n\n${PROSE}\n`);
  expect(readNewsPosts(dir).map((f) => f.path)).toEqual(["news/launch-week.md"]);
  const committed = checkNews(readNewsPosts(), { ...ctx, wikiPages: publishedWikiSlugs(), figureSize });
  expect(committed.problems).toEqual([]);
});

const FIG = "/news/figures/launch-week/map.webp";

test("a figure is its own paragraph with alt text and a .webp in the post's figures folder, at 1600x900", () => {
  const sizes: Record<string, { width: number; height: number }> = { [FIG]: { width: 1600, height: 900 }, "/news/figures/launch-week/small.webp": { width: 800, height: 450 } };
  const c = { ...ctx, figureSize: (src: string) => sizes[src] ?? null };
  const withBody = (body: string) => messages([file(`${FRONT}\n\n${PROSE}\n\n${body}\n`)], c);
  expect(withBody(`![The zone map](${FIG} "Where the camps are")`)).toEqual([]);
  expect(withBody(`![The zone map](${FIG})`)).toEqual([]);
  expect(withBody(`![](${FIG} "A caption is not alt text")`)).toEqual([expect.stringContaining("needs alt text")]);
  expect(withBody("![A map](https://example.com/map.webp)")).toEqual([expect.stringContaining("must be a .webp file in this post's folder, /news/figures/launch-week/")]);
  expect(withBody("![A map](/news/figures/other-post/map.webp)")).toEqual([expect.stringContaining("this post's folder")]);
  expect(withBody("![A map](/news/figures/launch-week/map.png)")).toEqual([expect.stringContaining("this post's folder")]);
  expect(withBody(`See ![A map](${FIG}) here.`)).toEqual([expect.stringContaining("a paragraph of its own")]);
  expect(withBody(`- ![A map](${FIG})`)).toEqual([expect.stringContaining("a paragraph of its own")]);
  expect(withBody("![A map](/news/figures/launch-week/missing.webp)")).toEqual([expect.stringContaining("is not a WebP file committed at web/public/news/figures/launch-week/missing.webp")]);
  expect(withBody("![A map](/news/figures/launch-week/small.webp)")).toEqual([expect.stringContaining("is 800x450; a figure is 1600x900")]);
  // A figure's words are not prose: a post of figures alone is short.
  expect(messages([file(`${FRONT}\n\n![${PROSE}](${FIG} "${PROSE}")\n`)], c)).toContainEqual(expect.stringContaining("this one has 0"));
});

test("a figure's size is read from its WebP header, lossy, lossless or extended", () => {
  const dir = mkdtempSync(join(tmpdir(), "figures-"));
  mkdirSync(join(dir, "news"));
  const webp = (chunk: string, fill: (b: Buffer) => void) => {
    const b = Buffer.alloc(30);
    b.write("RIFF", 0, "latin1");
    b.write("WEBP", 8, "latin1");
    b.write(chunk, 12, "latin1");
    fill(b);
    return b;
  };
  writeFileSync(join(dir, "news", "lossy.webp"), webp("VP8 ", (b) => { b.writeUInt16LE(1600, 26); b.writeUInt16LE(900, 28); }));
  writeFileSync(join(dir, "news", "lossless.webp"), webp("VP8L", (b) => b.writeUInt32LE((1599 | (899 << 14)) >>> 0, 21)));
  writeFileSync(join(dir, "news", "extended.webp"), webp("VP8X", (b) => { b.writeUIntLE(1599, 24, 3); b.writeUIntLE(899, 27, 3); }));
  writeFileSync(join(dir, "news", "fake.webp"), "not an image");
  for (const name of ["lossy", "lossless", "extended"]) expect(figureSize(`/news/${name}.webp`, dir)).toEqual({ width: 1600, height: 900 });
  expect(figureSize("/news/fake.webp", dir)).toBeNull();
  expect(figureSize("/news/missing.webp", dir)).toBeNull();
});

const TABLE = [
  "| Mob | Item | Drop rate |",
  "|---|---|:---:|",
  "| Defias Pillager | {item:2589} | See [[deadmines]] |",
  "| Edwin VanCleef | Cruel Barb | Rare |",
  "Table: Drop rates seen while testing",
].join("\n");

test("a table is a valid body block; its cells and caption count as prose", () => {
  const withBody = (body: string) => checkNews([file(`${FRONT}\n\n${body}\n`)], ctx);
  expect(withBody(`${PROSE}\n\n${TABLE}`).problems).toEqual([]);
  const table = withBody(TABLE).posts[0].post.blocks;
  // Header 4 words (Mob, Item, Drop rate), row one 5 (a token is one word), row two 5, caption 5.
  expect(postWords(table)).toBe(19);
  // Cell text alone is enough to reach the published-post minimum.
  const big = `| Zone | Notes |\n|---|---|\n${Array.from({ length: MIN_POST_WORDS }, (_, i) => `| z${i} | ${["stone", "river"][i % 2]} |`).join("\n")}`;
  expect(withBody(big).problems).toEqual([]);
  expect(messages([file(`${FRONT}\n\n${TABLE}`)])).toContainEqual(expect.stringContaining(`at least ${MIN_POST_WORDS} words`));
});

test("tokens and links in a table's cells and caption are checked like any other", () => {
  const bad = (cell: string) => messages([file(`${FRONT}\n\n${PROSE}\n\n| A | B |\n|---|---|\n| ${cell} | x |`)]);
  expect(bad("[[not-a-page]]")).toContainEqual(expect.stringContaining("[[not-a-page]] links to a wiki page that is not published"));
  expect(bad("{spell:5}")).toContainEqual(expect.stringContaining('"{spell:5}" is not a token'));
  expect(messages([file(`${FRONT}\n\n${PROSE}\n\n| A |\n|---|\n| x |\nTable: See [[not-a-page]]`)])).toContainEqual(expect.stringContaining("[[not-a-page]]"));
});

test("a malformed table fails the check with its line instead of drawing broken markup", () => {
  const problems = (table: string) => checkNews([file(`${FRONT}\n\n${PROSE}\n\n${table}\n`)], ctx).problems;
  expect(problems("| A | B |\n| 1 | 2 |")).toEqual([expect.objectContaining({ message: expect.stringContaining("separator line"), line: 14 })]);
  expect(problems("| A | B |\n|---|---|\n| 1 | 2 | 3 |")).toEqual([expect.objectContaining({ message: expect.stringContaining("row 1 has 3 cells; the header has 2") })]);
  expect(problems("| A | B |\n|---|---|\n| 1 |")).toEqual([expect.objectContaining({ message: expect.stringContaining("row 1 has 1 cells") })]);
  expect(problems("| A | B |\n|---|---|")).toEqual([expect.objectContaining({ message: expect.stringContaining("at least one data row") })]);
  expect(problems("| A |")).toEqual([expect.objectContaining({ message: expect.stringContaining("header row") })]);
  expect(problems("|  | B |\n|---|---|\n| 1 | 2 |")).toEqual([expect.objectContaining({ message: expect.stringContaining("header cells cannot be empty") })]);
});

test("an image in a table cell is refused, as one in a list is", () => {
  const body = `${PROSE}\n\n| A | B |\n|---|---|\n| ![map](/news/figures/launch-week/map.webp) | x |`;
  expect(messages([file(`${FRONT}\n\n${body}\n`)])).toEqual([expect.stringContaining("a paragraph of its own")]);
});
