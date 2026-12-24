// @vitest-environment jsdom
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Metadata } from "next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// The address the app router reports to the client component, set per test.
const address = vi.hoisted(() => ({ search: "" }));
vi.mock("next/link", () => ({
  default: ({ href, children, className, "aria-label": label }: { href: string; children: ReactNode; className?: string; "aria-label"?: string }) => (
    <a href={href} className={className} aria-label={label}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  useSearchParams: () => new URLSearchParams(address.search),
}));

import ClassesPage, * as indexRoute from "./page";
import ClassPage, * as hubRoute from "./[class]/page";
import UseClassButton, { RememberedClass } from "@/components/classes/UseClassButton";
import { navItems, phoneGroups } from "@/components/Header";
import { classesIndexable, classRaces, classSpellLevels, hubIndexable } from "@/lib/class-hub";
import { CLASS_CONTEXT_SLOT, classLabel, contextLinks } from "@/lib/class-context";
import { RACE_TABLE, RACIAL_NOTES } from "@/lib/race-traits";
import { CLIENT_PROFESSIONS } from "@/lib/professions";
import { TALENT_CLASSES, loadCatalog } from "@/lib/talents/catalogs";
import { fixture } from "@/lib/talents/fixture";
import { encodeBuild, encodeOrder } from "@/lib/talents/share";
import type { Ranks } from "@/lib/talents/types";

/* ---------- Fixture guides ---------- */

const RANKS: Ranks = { 11: { rank: 5 }, 21: { rank: 1 } };
const code = (classSlug: string) => encodeBuild({ classSlug, specId: fixture.specId, build: fixture.build, ranks: RANKS });
const PLANNED = encodeOrder(RANKS, [11, 11, 11, 11, 11, 21], "planned")!;

interface FixtureGuide { slug: string; title: string; classSlug: string; status?: "draft" | "published"; activity?: string; roles?: string; levels?: string; summary?: string }

function guideFile(g: FixtureGuide, id: number): string {
  const published = (g.status ?? "published") === "published";
  return `---
id: ${id}
slug: ${g.slug}
version: 1
status: ${published ? "published" : "draft"}
title: ${g.title}
summary: "${g.summary ?? "A test guide."}"
classSlug: ${g.classSlug}
activity: ${g.activity ?? "leveling"}
roles: ${g.roles ?? "[damage]"}
levels: ${g.levels ?? "{ from: 10, to: 60 }"}
code: ${code(g.classSlug)}
order: ${PLANNED}
author: Robin
reviewed: ${published ? "{ by: Kai, on: 2026-10-20, build: 1.0.0.1 }" : "null"}
history: ${published ? "[{ version: 1, on: 2026-10-20, by: Kai, build: 1.0.0.1, note: First published version. }]" : "[]"}
---

## Who it is for

Test words.
`;
}

/** A fresh guides folder (the reader keeps one copy per folder), pointed at through GUIDES_DIR. */
function stubGuides(guides: FixtureGuide[]): void {
  const dir = mkdtempSync(join(tmpdir(), "class-guides-"));
  writeFileSync(join(dir, "README.md"), "# not a guide");
  guides.forEach((g, i) => writeFileSync(join(dir, `${g.slug}.md`), guideFile(g, i + 1)));
  vi.stubEnv("GUIDES_DIR", dir);
}

const SOME: FixtureGuide[] = [
  { slug: "frost-leveling", title: "Frost leveling", classSlug: "mage", summary: "A Mage plan for levels 10 to 60." },
  { slug: "fire-draft", title: "Fire draft", classSlug: "mage", status: "draft" },
  { slug: "warrior-tanking", title: "Warrior tanking", classSlug: "warrior", activity: "dungeons", roles: "[tank, damage]", levels: "{ from: 20, to: 60 }" },
];

/* ---------- Rendering ---------- */

const visible = (html: string) => {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script").forEach((s) => s.remove());
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.nodeValue ?? "");
  return ` ${parts.join(" ")} `.replace(/\s+/g, " ");
};
const hub = async (slug: string) => renderToStaticMarkup(await ClassPage({ params: Promise.resolve({ class: slug }) }));
const hubMetadata = (slug: string) => hubRoute.generateMetadata({ params: Promise.resolve({ class: slug }) });
const index = async () => renderToStaticMarkup(await ClassesPage());
/** The line under the page title. */
const ledeOf = (html: string) => visible(html.match(/<\/h1>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "");
/** The part of the page under one section heading, up to the next. */
const section = (html: string, id: string) => {
  const at = html.indexOf(`id="${id}"`);
  return at < 0 ? "" : html.slice(at, html.indexOf("</section>", at));
};

function complete(path: string, m: Metadata) {
  const title = String(m.title);
  expect(title, path).toMatch(/^WoW Forever /);
  expect(String(m.description).length, `${path}: ${m.description}`).toBeGreaterThanOrEqual(120);
  expect(String(m.description).length, `${path}: ${m.description}`).toBeLessThanOrEqual(160);
  expect(m.alternates?.canonical, path).toBe(path);
  const og = m.openGraph as { title?: string; url?: string; description?: string };
  expect(og.title, path).toBe(`${title} · Everloot`);
  expect(og.url, path).toBe(path);
  expect(og.description, path).toBe(m.description);
}

beforeEach(() => {
  address.search = "";
  localStorage.clear();
  stubGuides([]);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("class hubs", () => {
  test("the nine classes each have a hub, built once per deploy, and any other address is a 404", async () => {
    expect(hubRoute.generateStaticParams().map((p) => p.class)).toEqual(TALENT_CLASSES);
    expect(hubRoute.dynamicParams).toBe(false);
    // Built at deploy, and the build fails before a page is rendered for a request: the guides are read from
    // kb/guides while building, never by a request.
    expect(hubRoute.dynamic).toBe("error");
    expect(indexRoute.dynamic).toBe("error");
    for (const bad of ["deathknight", "Mage", "choose", "mage "]) await expect(hub(bad), bad).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await hubMetadata("deathknight")).robots).toEqual({ index: false, follow: true });
  });

  test("with no reviewed guide a hub says so, names no role, names its talent trees only as the calculator's, and is indexed for its racial traits", async () => {
    const html = await hub("mage");
    const page = visible(html.replace(section(html, "talents"), ""));
    // The shared empty state (guides-empty.test.tsx holds its words), named for the class.
    expect(visible(section(html, "guides"))).toContain("We don't have a Mage guide yet.");
    expect(section(html, "guides")).toContain("data-guides-empty");
    // The line under the title does not promise guides that are not there.
    expect(ledeOf(html)).toContain("talent calculator");
    expect(ledeOf(html)).not.toMatch(/guide/i);
    // The racial traits quote the game's own text ("increased damage or healing"), which names no role for the class.
    const races = section(html, "races");
    const ours = visible(html.replace(races, ""));
    for (const role of ["tank", "healer", "damage", "dps"]) expect(ours.toLowerCase(), role).not.toContain(role);
    for (const tree of (await loadCatalog("mage")).trees) expect(page, tree.name).not.toContain(tree.name);
    const m = await hubMetadata("mage");
    // The game files' racial traits for the races that can play it are content a search can land on.
    expect(m.robots).toEqual({ index: true, follow: true });
    complete("/classes/mage", m);
  });

  test("a hub leads with talents, spells, professions and gear; guides come first only once there is one", async () => {
    const order = (html: string) => [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("section[aria-labelledby]")].map((s) => s.getAttribute("aria-labelledby"));
    const html = await hub("mage");
    expect(order(html)).toEqual(["talents", "spells", "professions", "gear", "plan", "forever", "races", "guides"]);
    expect(String((await hubMetadata("mage")).description)).not.toMatch(/guide/i);
    const professions = section(html, "professions");
    for (const p of CLIENT_PROFESSIONS) expect(professions, p.name).toContain(`href="/tools/professions/${p.slug}?class=mage"`);
    stubGuides(SOME);
    expect(order(await hub("mage"))).toEqual(["guides", "talents", "spells", "professions", "gear", "plan", "forever", "races"]);
  });

  test("a hub with neither a reviewed guide nor any racial trait stays out of search, and so does the index", () => {
    const empty = { ...RACE_TABLE, races: RACE_TABLE.races.map((r) => ({ ...r, traits: [] })) };
    for (const slug of TALENT_CLASSES) {
      expect(hubIndexable(slug, new Map(), empty), slug).toBe(false);
      expect(hubIndexable(slug, new Map()), slug).toBe(true);
    }
    expect(classesIndexable(new Map(), empty)).toBe(false);
    expect(classesIndexable(new Map())).toBe(true);
  });

  test("a reviewed guide shows on its own class's hub only, with the activity, levels and roles it was reviewed for; a draft never does", async () => {
    stubGuides(SOME);
    const mage = await hub("mage");
    const guides = section(mage, "guides");
    expect(guides).toContain('href="/guides/frost-leveling"');
    expect(visible(guides)).toContain("Frost leveling");
    expect(visible(guides)).toContain("A Mage plan for levels 10 to 60.");
    expect(visible(guides)).toContain("Leveling · Levels 10–60 · Damage");
    for (const other of ["Fire draft", "fire-draft", "Warrior tanking"]) expect(mage, other).not.toContain(other);
    expect(mage).not.toContain("data-guides-empty");
    expect(ledeOf(mage)).toContain("1 reviewed Mage guide, the talent calculator");
    expect(visible(section(await hub("warrior"), "guides"))).toContain("Dungeons · Levels 20–60 · Tank, Damage");
    expect(visible(section(await hub("priest"), "guides"))).toContain("We don't have a Priest guide yet.");
    expect((await hubMetadata("mage")).robots).toEqual({ index: true, follow: true });
    expect((await hubMetadata("warrior")).robots).toEqual({ index: true, follow: true });
    expect((await hubMetadata("priest")).robots).toEqual({ index: true, follow: true });
  });

  test("every hub's title and description fit, with and without reviewed guides", async () => {
    for (const guides of [[], SOME, TALENT_CLASSES.flatMap((c, i) => [0, 1].map((n) => ({ slug: `${c}-${n}`, title: `Guide ${i}.${n}`, classSlug: c })))]) {
      stubGuides(guides);
      for (const slug of TALENT_CLASSES) complete(`/classes/${slug}`, await hubMetadata(slug));
      complete("/classes", await indexRoute.generateMetadata());
    }
  });

  test("the hub links the calculator, the database and dungeon preparation, through pages that exist, with its class", async () => {
    const page = section(await hub("mage"), "plan");
    const links = contextLinks({ classSlug: "mage" }).filter((l) => l.key !== "hub");
    for (const link of links) expect(page, link.key).toContain(`href="${link.href}"`);
    expect(page).toContain('href="/database/spells?class=mage"');
    expect(page).not.toContain("/tools/talents/warrior");
    // The spell link opens a subset, and the hub names it as exactly that.
    expect(visible(page)).toContain("Mage spells on the class's skill lines and in its talent catalog");
    // So does the item link: the item list narrows to what the class can use by the game files.
    expect(page).toContain('href="/database/items?class=mage"');
    expect(visible(page)).toContain("Items a Mage can use by its proficiencies in the game files");
  });

  test("the class navigation links its ability ranks, calculator and patch note search", async () => {
    const doc = new DOMParser().parseFromString(await hub("mage"), "text/html");
    const nav = doc.querySelector('nav[aria-label="Mage pages"]');
    expect(nav?.querySelector('[aria-current="page"]')?.textContent).toBe("Overview");
    expect(nav?.querySelector('a[href="/classes/mage/spells"]')?.textContent).toBe("Abilities");
    expect(nav?.querySelector('a[href="/tools/talents/mage"]')?.textContent).toBe("Talents");
    expect(nav?.querySelector('a[href="/changes?q=Mage"]')?.getAttribute("aria-label")).toBe("Patch notes mentioning Mage");
  });

  test("the hub links the census narrowed to its class and the class ranking, and prints no count of its own", async () => {
    for (const [slug, name] of [["mage", "Mage"], ["druid", "Druid"]] as const) {
      const html = await hub(slug);
      const page = section(html, "forever");
      expect(visible(page), slug).toContain(`${name} on Forever`);
      expect(page, slug).toContain(`href="/census?class=${slug}"`);
      expect(page, slug).toContain('href="/rankings/classes"');
      expect(visible(page), slug).toContain(`Where ${name} ranks this week`);
      // Built once per deploy, the page cannot carry the week's count; the census page shows it, from 10 characters.
      expect(visible(page), slug).not.toMatch(/\d+%/);
      expect(visible(page), slug).toContain("from 10 characters");
      expect(page, slug).not.toContain("/census?class=warrior");
      expect(html.indexOf('id="plan"'), slug).toBeLessThan(html.indexOf('id="forever"'));
      expect(html.indexOf('id="forever"'), slug).toBeLessThan(html.indexOf('id="races"'));
    }
  });

  test("the hub's links carry the level and role of its address, added in the browser since the page is built once", async () => {
    const hrefs = () => [...container!.querySelectorAll('[aria-labelledby="plan"] a')].map((a) => a.getAttribute("href"));
    const destinations = (context: Parameters<typeof contextLinks>[0]) => contextLinks(context).filter((l) => l.key !== "hub").map((l) => l.href);
    address.search = "level=25&role=damage";
    await mount(await ClassPage({ params: Promise.resolve({ class: "mage" }) }));
    expect(hrefs()).toEqual(destinations({ classSlug: "mage", level: 25, role: "damage" }));
    expect(hrefs()).toContain("/database/items?class=mage&level=25&role=damage");
    // An address the hub cannot read leaves its links with the class alone.
    address.search = "level=99&role=damage";
    await mount(await ClassPage({ params: Promise.resolve({ class: "mage" }) }));
    expect(hrefs()).toEqual(destinations({ classSlug: "mage" }));
  });

  test("who can be the class comes from Blizzard's race table, with the new combinations marked", async () => {
    expect(classRaces("mage")).toEqual([
      { faction: "Horde", races: [{ race: "Orc", isNew: true }, { race: "Troll", isNew: false }, { race: "Undead", isNew: false }] },
      { faction: "Alliance", races: [{ race: "Gnome", isNew: false }, { race: "Human", isNew: false }, { race: "Skyborne", isNew: false }] },
    ]);
    expect(classRaces("druid").map((f) => [f.faction, f.races.map((r) => r.race)])).toEqual([["Horde", ["Tauren", "Skyborne"]], ["Alliance", ["Night Elf", "Skyborne"]]]);
    const races = section(await hub("mage"), "races");
    for (const race of ["Orc", "Troll", "Undead", "Gnome", "Human", "Skyborne"]) expect(visible(races), race).toContain(race);
    for (const race of ["Tauren", "Dwarf", "Night Elf"]) expect(visible(races), race).not.toContain(race);
    expect(races).toContain('href="/wow-forever#races"');
  });

  test("each race that can be the class shows its racial traits from the game files, labelled once with the build", async () => {
    const races = visible(section(await hub("warlock"), "races"));
    // Orc's four, each with active or passive and the short text, colour codes gone.
    expect(races).toContain("Blood Fury");
    expect(races).toContain("Increases Attack Power and Spell Power by 10% for 15 sec");
    expect(races).toContain("Hardiness");
    expect(races).toMatch(/Active/);
    expect(races).toMatch(/Passive/);
    expect(races).not.toMatch(/\|c|\|r/);
    // Undead, Troll, Human and Gnome are Warlocks too; Tauren and Dwarf are not, so their traits are not here.
    for (const trait of ["Will of the Forsaken", "Berserking", "Will to Survive", "Escape Artist"]) expect(races, trait).toContain(trait);
    for (const trait of ["War Stomp", "Stoneform"]) expect(races, trait).not.toContain(trait);
    // The label is said once for the section, with the build, not on every row.
    expect(races.match(/found in game files, unconfirmed/gi)).toHaveLength(1);
    expect(races).toContain(RACE_TABLE.build.version);
  });

  test("a hub's racial traits carry Blizzard's October 26 changes, with the notes linked", async () => {
    const html = section(await hub("warlock"), "races");
    const races = visible(html);
    // Orc: "Savage removed" and "Command re-added, increasing Warlock and Hunter pet damage by 5%." Build 70755 has it
    // in the files, so the page shows the files' words for it.
    expect(races).not.toContain("Savage");
    expect(races).toContain("Command");
    expect(races).toContain("Increases damage done by Hunter and Warlock pets by 5%");
    // Human: "Ruthless now increases critical chance by 1% (was 2%)." Troll: "Berserking duration increased to 15 seconds."
    expect(races).toContain("Increases spell and ability critical chance by 1%");
    expect(races).not.toContain("critical chance by 2%");
    expect(races).toContain("Increases casting and attack speed by 10% for 15 sec");
    expect(html).toContain(`href="${RACIAL_NOTES.sourceUrl}"`);
  });

  test("the talent trees section names the catalog's three trees, each linking the calculator, and no role", async () => {
    for (const slug of ["mage", "warrior"] as const) {
      const html = section(await hub(slug), "talents");
      const catalog = await loadCatalog(slug);
      expect(catalog.trees).toHaveLength(3);
      for (const tree of catalog.trees) expect(visible(html), tree.name).toContain(tree.name);
      expect(html.match(new RegExp(`href="/tools/talents/${slug}"`, "g"))?.length ?? 0, slug).toBeGreaterThanOrEqual(3);
      for (const role of ["tank", "healer", "damage", "dps"]) expect(visible(html).toLowerCase(), role).not.toContain(role);
      // The starter builds are all drafts in kb/curated/builds.yaml: none is linked until the team publishes one.
      expect(html, slug).not.toContain("/b/EL1-");
    }
  });

  test("weapons and armor are the class's proficiencies in the game files, labelled unconfirmed, each linking its item list for the class", async () => {
    const warrior = section(await hub("warrior"), "gear");
    expect(warrior).toContain('href="/database/items/armor/plate?class=warrior"');
    expect(visible(warrior)).toMatch(/Plate from level 40/);
    expect(warrior).toContain('data-badge="files"');
    expect(visible(warrior)).toContain("build 1.60.1.71619");
    const mage = section(await hub("mage"), "gear");
    expect(mage).toContain('href="/database/items/armor/cloth?class=mage"');
    expect(mage).toContain('href="/database/items/weapons/staves?class=mage"');
    expect(visible(mage)).not.toContain("Plate");
  });

  test("the spells section counts the class's spells by the level the files give and links the list by level", async () => {
    const html = section(await hub("mage"), "spells");
    expect(html).toContain('href="/classes/mage/spells"');
    const { levels, unleveled } = classSpellLevels("mage");
    const placed = levels.reduce((n, l) => n + l.spells.length, 0);
    // The same count, in the same words, as the list by level opens with (classes/[class]/spells).
    expect(visible(html)).toContain(`${placed} Mage spells have a level in the game files, from level ${levels[0]!.level} to ${levels.at(-1)!.level}`);
    expect(visible(html)).toContain(`${unleveled} more have no level in the files`);
    expect(html).toContain('href="/database/spells?class=mage"');
  });

  test("the armory board for the class is a link, never a number, since the hub is not an ad-free page", async () => {
    const html = section(await hub("mage"), "forever");
    expect(html).toContain('href="/armory/rankings/item-level?class=mage"');
    expect(visible(html)).toContain("Top Mage characters by item level");
    expect(visible(html)).not.toMatch(/\d+(\.\d+)? item level/);
  });

  test("a hub with reviewed guides names their roles under the title; one without names none", async () => {
    stubGuides(SOME);
    const header = (html: string) => html.slice(0, html.indexOf("</header>"));
    expect(visible(header(await hub("warrior")))).toContain("Roles in its reviewed guides: Tank, Damage");
    expect(visible(header(await hub("priest")))).not.toContain("Roles");
  });

  test("no header or Tools menu link points at the class pages yet", () => {
    const hrefs = [false, true].flatMap((on) => phoneGroups(navItems({ guilds: on, players: on, profiles: on, savedBuilds: on })).flatMap((g) => g.links.map((l) => l.href)));
    expect(hrefs.filter((h) => h === "/classes" || h.startsWith("/classes/"))).toEqual([]);
  });
});

describe("the class index", () => {
  const card = (doc: Document, slug: string) => doc.querySelector(`h2 > a[href="/classes/${slug}"]`)?.closest("li");

  test("lists the nine hubs with their reviewed guides, and is indexed once one hub is", async () => {
    const empty = await index();
    const doc = new DOMParser().parseFromString(empty, "text/html");
    for (const slug of TALENT_CLASSES) {
      const entry = card(doc, slug);
      expect(entry, slug).toBeTruthy();
      expect(entry?.querySelector("h2")?.textContent).toBe(classLabel(slug));
      expect(entry?.querySelector(`a[href="/classes/${slug}/spells"]`)).toBeTruthy();
      expect(entry?.querySelector(`a[href="/tools/talents/${slug}"]`)).toBeTruthy();
      expect(entry?.querySelector(`a[href="/changes?q=${classLabel(slug)}"]`)).toBeTruthy();
      for (const tree of (await loadCatalog(slug)).trees) expect(entry?.textContent).toContain(tree.name);
    }
    // With no guide the index says nothing about guides: not on the page, not in its description.
    expect(doc.querySelector("[data-guides-empty]")).toBeNull();
    expect(doc.body.textContent).not.toMatch(/reviewed|contract/i);
    expect((await indexRoute.generateMetadata()).description).not.toMatch(/guide/i);
    expect(ledeOf(empty)).not.toMatch(/guide/i);
    expect(empty).not.toMatch(/\d+ reviewed guides?/);
    // No guide yet, but every hub carries its races' traits, so the index is indexed too.
    expect((await indexRoute.generateMetadata()).robots).toEqual({ index: true, follow: true });

    stubGuides(SOME);
    const listed = await index();
    const withGuides = new DOMParser().parseFromString(listed, "text/html");
    expect(card(withGuides, "mage")?.textContent).toContain("1 reviewed guide");
    expect(card(withGuides, "warrior")?.textContent).toContain("1 reviewed guide");
    expect(card(withGuides, "priest")?.textContent).not.toContain("reviewed guide");
    expect(listed).not.toContain("data-guides-empty");
    expect((await indexRoute.generateMetadata()).robots).toEqual({ index: true, follow: true });
  });
});

/* ---------- On this browser ---------- */

let container: HTMLDivElement | null = null;
let root: Root | null = null;

async function mount(el: ReactNode) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (root) await act(async () => root!.unmount());
  container?.remove();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(el));
}
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

const text = () => (container?.textContent ?? "").replace(/\s+/g, " ");
const button = (label: string) => [...container!.querySelectorAll("button")].find((b) => b.textContent === label) ?? null;
const link = (label: string) => [...container!.querySelectorAll("a")].find((a) => a.textContent === label) ?? null;
const click = async (label: string) => {
  const b = button(label);
  expect(b, label).not.toBeNull();
  await act(async () => b!.click());
};
const saved = () => JSON.parse(localStorage.getItem(CLASS_CONTEXT_SLOT) ?? "null");

describe("remembering a class on this browser", () => {
  test("keeps the hub's class with the link's level and role, says so once the browser kept them, and forgets on request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    address.search = "level=25&role=damage";
    await mount(<UseClassButton classSlug="mage" />);
    expect(text()).toContain("From this link: level 25, damage.");
    expect(link("Show Mage without them")?.getAttribute("href")).toBe("/classes/mage");
    await click("Remember Mage, level 25, damage on this browser");
    expect(saved()).toEqual({ classSlug: "mage", level: 25, role: "damage" });
    expect(container!.querySelector('[role="status"]')?.textContent).toBe("Remembered on this browser.");
    await click("Forget");
    expect(saved()).toBeNull();
    expect(button("Remember Mage, level 25, damage on this browser")).not.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("a class this browser remembers never replaces the class, level or role the link opens", async () => {
    localStorage.setItem(CLASS_CONTEXT_SLOT, JSON.stringify({ classSlug: "warrior", level: 20 }));
    await mount(<UseClassButton classSlug="mage" />);
    expect(text()).toContain("This browser remembers Warrior, level 20.");
    expect(link("Open it")?.getAttribute("href")).toBe("/classes/warrior?level=20");
    expect(button("Remember Mage instead")).not.toBeNull();
    expect(saved()).toEqual({ classSlug: "warrior", level: 20 });
    // The page itself is the link's class whatever the browser remembers.
    const page = await hub("mage");
    expect(page).toContain('href="/tools/talents/mage"');
    expect(page).not.toContain("warrior?level=20");

    // A remembered level for the same class is offered, not added to this link's context.
    localStorage.setItem(CLASS_CONTEXT_SLOT, JSON.stringify({ classSlug: "mage", level: 40 }));
    await mount(<UseClassButton classSlug="mage" />);
    expect(text()).toContain("This browser remembers Mage, level 40.");
    expect(text()).not.toContain("From this link");
    await click("Remember Mage instead");
    expect(saved()).toEqual({ classSlug: "mage" });
  });

  test("a browser that will not keep it never shows it as kept", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    await mount(<UseClassButton classSlug="mage" />);
    await click("Remember Mage on this browser");
    expect(text()).not.toContain("Remembered on this browser.");
    expect(container!.querySelector('[role="alert"]')?.textContent).toBe("This browser did not keep it: its site storage is off or full.");
    expect(saved()).toBeNull();
    expect(button("Remember Mage on this browser")).not.toBeNull();
  });

  test("a link's level or role that cannot be read is named and left out, and the class still opens", async () => {
    address.search = "level=99&role=damage";
    await mount(<UseClassButton classSlug="mage" />);
    expect(text()).toContain('"99" is not a level from 1 to 60. This page leaves the link\'s level and role out.');
    expect(text()).not.toContain("From this link");
    expect(button("Remember Mage on this browser")).not.toBeNull();
  });

  test("the class index offers the remembered class as a link, and moves nobody", async () => {
    const before = window.location.href;
    localStorage.setItem(CLASS_CONTEXT_SLOT, JSON.stringify({ classSlug: "mage", level: 25 }));
    await mount(<RememberedClass />);
    expect(text()).toContain("Remembered on this browser:");
    expect(link("Mage, level 25")?.getAttribute("href")).toBe("/classes/mage?level=25");
    expect(window.location.href).toBe(before);
    for (const stale of [null, JSON.stringify({ classSlug: "deathknight" })]) {
      if (stale) localStorage.setItem(CLASS_CONTEXT_SLOT, stale); else localStorage.clear();
      await mount(<RememberedClass />);
      expect(container!.innerHTML, String(stale)).toBe("");
    }
  });
});
