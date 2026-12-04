import { expect, test } from "vitest";
import { attunementFollowUps, attunementReply } from "./attunement";

test("a misspelled Onyxia attunement question gives the bag requirement and both faction starters", () => {
  const reply = attunementReply("What is the onyxia attuntment", [])!;
  expect(reply.text).toContain("[Drakefire Amulet](/database/items/16309) in their bags");
  expect(reply.text).toContain("Dragonkin Menace");
  expect(reply.text).toContain("Blood and Thunder");
  expect(reply.text).toContain("Which faction are you playing?");
  expect(reply.sources.some((source) => source.startsWith("https://news.blizzard.com/"))).toBe(true);
  expect(attunementFollowUps(reply.steps).map((choice) => choice.label)).toEqual(["Alliance route", "Horde route"]);

  const horde = attunementReply("I'm Horde", reply.steps)!;
  expect(horde.text).toContain("Warlord Goretooth");
  expect(horde.text).toContain("Warchief Rend Blackhand");
  expect(horde.text).toContain("Axtroz");
  expect(horde.text).not.toContain("Marshal Windsor");
  expect(horde.pages[0]).toMatch(/#attunement-horde$/);
});

test("a faction in the first question opens its route and keeps item and loot lookups separate", () => {
  const alliance = attunementReply("How do I get the Drakefire Amulet as Alliance?", [])!;
  expect(alliance.text).toContain("Helendis Riverhorn");
  expect(alliance.text.indexOf("Abandoned Hope")).toBeLessThan(alliance.text.indexOf("A Crumpled Up Note"));
  expect(alliance.text).toContain("Haleh");
  expect(alliance.pages[0]).toMatch(/#attunement-alliance$/);
  for (const q of ["Where is Onyxia’s Lair?", "Onyxia loot table", "Drakefire Amulet", "Onyxia attunement in Classic Era", "Horde"]) {
    expect(attunementReply(q, []), q).toBeNull();
  }
});
