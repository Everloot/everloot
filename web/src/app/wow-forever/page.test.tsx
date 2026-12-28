import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { lostOnPhone } from "@/test/phone-facts";
import { LAUNCH } from "@/data/wow-forever";
import { POSTS, RULESETS, RULESETS_POST } from "@/data/wow-forever-launch";
import { postPath } from "@/lib/changes";
import { RACE_TABLE, RACIAL_NOTES } from "@/lib/race-traits";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import Page, { metadata, revalidate } from "./page";

const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const at = async (iso: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
  return renderToStaticMarkup(await Page());
};
const section = (html: string, id: string) => {
  const start = html.indexOf(`aria-labelledby="${id}"`);
  return html.slice(start, html.indexOf("</section>", start));
};

afterEach(() => vi.useRealTimers());

test("the page is for people new to the game: out since the launch date, first steps, nothing told as if still ahead", async () => {
  const html = await at("2026-12-23T12:00:00Z");
  const order = ["launch", "checklist", "rulesets", "faq", "races", "latest"].map((id) => html.indexOf(`aria-labelledby="${id}"`));
  expect(order.every((n) => n > 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  const text = visible(html);
  expect(visible(section(html, "launch"))).toContain("WoW: Forever is out. It launched on November 4, 2026, the date in Blizzard's announcement.");
  for (const past of ["When does WoW: Forever launch", "reservation", "reserve character names", "Before launch", "Launch week", "Launch day", "Not open yet", "If Blizzard changes the date", "When do the raids open"])
    expect(text, past).not.toContain(past);
  const steps = section(html, "checklist");
  expect(visible(steps)).toContain("New here? Start with this");
  expect(steps.match(/<li/g)).toHaveLength(5);
  expect(visible(steps)).toContain("Blizzard set December 9 for them");
  expect(steps).toContain('href="/tools/talents"');
  expect(steps).toContain('href="/addons"');
});

test("the page title, its description and the structured data say the same: out, with the launch date", async () => {
  const html = await at("2026-12-23T12:00:00Z");
  const said = `${metadata.title} ${metadata.description}`;
  expect(said).toContain("out since November 4, 2026");
  expect(said).toContain("New Player Guide");
  expect(said).not.toMatch(/launch date|checklist/i);
  const data = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]!;
  expect(data).toContain(JSON.stringify(metadata.description).slice(1, -1));
  expect(data).not.toMatch(/launch date|checklist/i);
});

test("the ruleset table lists every ruleset and links the explainer and Blizzard's article", async () => {
  const html = await at("2026-10-26T12:00:00Z");
  const rulesets = section(html, "rulesets");
  expect(rulesets.match(/<tr/g)).toHaveLength(RULESETS.length + 1);
  for (const r of RULESETS) expect(visible(rulesets)).toContain(r.name);
  expect(rulesets).toContain(`href="${RULESETS_POST.path}"`);
  expect(rulesets).toContain(`href="${RULESETS_POST.blizzardUrl}"`);
});

test("the FAQ has seven questions, every answer carries a link, and each date matches its post", async () => {
  const html = await at("2026-10-26T12:00:00Z");
  const faq = section(html, "faq");
  expect(faq.match(/<h3/g)).toHaveLength(7);
  for (const answer of faq.split("<h3").slice(1)) expect(answer).toContain("<a ");
  const text = visible(faq);
  expect(text).toContain("November 4, 2026, at 3:00 p.m. PST");
  expect(text).toContain("Is WoW: Forever out? Yes. It launched on");
  expect(text).toContain("Blizzard set December 9 for Barrow Deeps");
  expect(text).toContain("closed it on October 23");
  expect(faq).toContain(`href="${LAUNCH.sourceUrl}"`);
  for (const ref of Object.values(POSTS)) expect(html).toContain(`href="${postPath(ref)}"`);
});

test("after launch the page reads as launched: RP-PvP in the past tense, no name-reservation plan, no beta data, rebuilt hourly", async () => {
  const html = await at("2026-11-07T12:00:00Z");
  const text = visible(html);
  expect(text).toContain("The RP-PvP ruleset opened with the launch on November 4.");
  // The sentence and the link that follows it keep their space in the markup, not only after tags are stripped.
  expect(html).toContain("November 4. <a");
  expect(text).not.toContain("name reservations");
  expect(text).not.toContain("beta data");
  expect(text).toContain("unconfirmed, read from build 1.60.1");
  expect(revalidate).toBe(3600);
});

test("each faction's racial traits sit under its race table, by name with active or passive, labelled once with the build", async () => {
  const races = section(await at("2026-10-26T12:00:00Z"), "races");
  expect(races).toContain("Horde: racial traits");
  expect(races).toContain("Alliance: racial traits");
  const text = visible(races);
  for (const trait of ["Blood Fury", "War Stomp", "Will to Survive", "Shadowmeld", "Skysight", "Read Leyline"]) expect(text, trait).toContain(trait);
  expect(text.match(/found in game files, unconfirmed/gi)).toHaveLength(1);
  expect(text).toContain(RACE_TABLE.build.version);
});

test("the race tables show Forever's final racials from Blizzard's October 26 notes, not the traits it removed", async () => {
  const races = section(await at("2026-10-28T12:00:00Z"), "races");
  const text = visible(races);
  // "Earth Fury (2% increased critical strike damage and healing) removed." / "Savage removed (1% increased critical strike chance)."
  for (const gone of ["Earth Fury", "Savage"]) expect(text, gone).not.toContain(gone);
  for (const added of ["Artisan's Precision", "Command"]) expect(text, added).toContain(added);
  expect(races).toContain(`href="${RACIAL_NOTES.sourceUrl}"`);
  expect(text).toContain("Updated 26 October");
});


test("new players see start jobs before launch details and the chooser beside the ruleset table", async () => {
  const html = await at("2026-11-15T12:00:00Z");
  const jobs = section(html, "start-here");
  expect(jobs.match(/<li /g)).toHaveLength(9);
  expect(jobs).not.toContain("/classes/choose");
  expect(html.indexOf('aria-labelledby="start-here"')).toBeLessThan(html.indexOf('aria-labelledby="launch"'));
  expect(section(html, "rulesets")).toContain("Find your ruleset");
  expect(section(html, "rulesets")).toContain("Not confirmed yet");
});

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const captioned = (document: Document, caption: string) =>
  [...document.querySelectorAll("table")].find((t) => t.querySelector("caption")?.textContent === caption)!;

test("on a phone the rulesets and racial traits keep every column under the row's name", async () => {
  const { document } = new JSDOM(await at("2026-12-23T12:00:00Z")).window;
  for (const caption of ["WoW: Forever rulesets", "Horde: racial traits", "Alliance: racial traits"])
    expect(lostOnPhone(captioned(document, caption)), caption).toEqual([]);
});

test("on a phone each race names exactly the classes its row marks, and says which are new", async () => {
  const { document } = new JSDOM(await at("2026-12-23T12:00:00Z")).window;
  const words = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
  const lists = [...document.querySelectorAll("[data-phone-classes]")];
  expect(lists).toHaveLength(10);
  let fresh = 0;
  for (const list of lists) {
    const row = list.closest("tr")!;
    const heads = [...row.closest("table")!.querySelectorAll("thead th")].slice(1).map(words);
    // The wide table's own cells, in order: "Playable", "New" or "Not playable".
    const expected = [...row.children].slice(1).map(words).flatMap((cell, i) =>
      cell === "Not playable" ? [] : [cell === "New" ? `${heads[i]} New` : heads[i]!]);
    expect(expected.length).toBeGreaterThan(0);
    expect([...list.querySelectorAll("li")].map(words)).toEqual(expected);
    fresh += expected.filter((c) => c.endsWith(" New")).length;
  }
  expect(fresh).toBeGreaterThan(0);
});
