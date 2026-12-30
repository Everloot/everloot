import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CLASS_HOTFIX_NOTES, HOTFIX_BUILD, HOTFIX_REVIEW_DATE } from "@/lib/talents/hotfixes";
import { TalentClassHotfixes } from "./TalentPatchStatus";

const page = (slug: string) => renderToStaticMarkup(<TalentClassHotfixes build={HOTFIX_BUILD} slug={slug} />);
const row = (slug: string, date: string) => page(slug).match(new RegExp(`<li><time dateTime="${date}"[\\s\\S]*?</li>`, "i"))?.[0] ?? "";

// Blizzard's class changes of the reviewed week. A page that says it is reviewed through a date shows what changed by then.
test.each([
  ["paladin", "2026-12-15", ["Holy Shock", "Oath of Light", "Infusion of Light", "Illumination", "Light’s Vigil"]],
  ["priest", "2026-12-15", ["Penance", "Soul Warding", "Power Infusion", "Power Word: Shield"]],
  ["shaman", "2026-12-15", ["Riptide", "Purification", "Tidal Focus", "Mana Tide Totem"]],
  ["warrior", "2026-12-15", ["Mortal Strike", "Spearing Strike", "Enrage", "Iron Will"]],
  ["warrior", "2026-12-16", ["Enrage"]],
  ["mage", "2026-12-17", ["Arcane Wrath", "Counterspell"]],
  ["warlock", "2026-12-17", ["Rain of Fire"]],
])("the %s page lists Blizzard's %s changes", (slug, date, names) => {
  const shown = row(slug, date);
  for (const name of names) expect(shown).toContain(name);
});

test("each class lists one note per day, newest first, and none after the review date", () => {
  for (const [slug, notes] of Object.entries(CLASS_HOTFIX_NOTES)) {
    const dates = notes.map((note) => note.date);
    expect(dates, slug).toEqual([...new Set(dates)].sort().reverse());
    expect(dates[0]! <= HOTFIX_REVIEW_DATE, slug).toBe(true);
  }
});
