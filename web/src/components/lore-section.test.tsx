import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));

import LoreSection from "./LoreSection";

const match = { extId: "deadmines", name: "Deadmines", intro: "The Deadmines are expansive, winding tunnels.", sourceId: "warcraft-wiki" };

test("an entity page's Lore uses the data-section heading and the page's 14 px text", () => {
  const html = renderToStaticMarkup(<LoreSection match={match} />);
  expect(html).toMatch(/<h2 id="lore" class="[^"]*text-h2-sm[^"]*">Lore<\/h2>/);
  expect(html).not.toContain("text-xl");
  expect(html).toMatch(/<p class="text-cell text-fg">The Deadmines are expansive/);
});

test("an intro written for another level says so before the text, with the level in Forever", () => {
  const onyxia = { ...match, intro: "Onyxia's Lair is a level 80 raid dungeon." };
  const at = (level?: number) => renderToStaticMarkup(<LoreSection match={onyxia} level={level} />);
  const html = at(60);
  expect(html).toContain("This text describes another version of the game. In WoW: Forever it is level 60.");
  expect(html.indexOf("another version")).toBeLessThan(html.indexOf("level 80 raid"));
  // The same level, or no level to compare with, says nothing.
  expect(at(80)).not.toContain("another version");
  expect(at()).not.toContain("another version");
  // Only the level of the place itself counts, not that of a quest or of the characters who may enter.
  for (const intro of [
    "A level 60 raid, entered after a level 50 quest.",
    "A level 60 40-player raid with a level 55 raid quest for characters of level 50 or higher.",
    "This is a level 60 raid dungeon. A level 55 raid entrance quest unlocks it.",
    "This is a level 60 raid dungeon. Its key is a level 55 dungeon quest reward.",
  ]) expect(renderToStaticMarkup(<LoreSection match={{ ...match, intro }} level={60} />)).not.toContain("another version");
  // The place itself at another level is caught however the sentence goes on.
  for (const intro of ["It is a level 80 raid.", "It is a level 80 raid dungeon located in the marsh.", "It was a level-80 40-player raid in Dustwallow Marsh.", "It is a level 80 raid instance, home of Onyxia", "It is a level 80 dungeon"])
    expect(renderToStaticMarkup(<LoreSection match={{ ...match, intro }} level={60} />)).toContain("another version");
});

test("no match draws nothing", () => {
  expect(renderToStaticMarkup(<LoreSection match={null} />)).toBe("");
});
