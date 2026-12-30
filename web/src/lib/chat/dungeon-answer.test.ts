import { expect, test, vi } from "vitest";
import { dungeonAnswer } from "./dungeon-answer";
import { dungeonQuestion } from "./dungeons";
import { composerSuggestion, followUpOptions } from "./follow-ups";

vi.mock("@/lib/instances", async (original) => ({
  ...await original<typeof import("@/lib/instances")>(),
  loadInstanceSightings: async () => ({ unreachable: true }),
}));
vi.mock("@/lib/game-assets", async (original) => ({
  ...await original<typeof import("@/lib/game-assets")>(),
  loadSiteAssets: async () => null,
}));

test("the Deadmines entrance lookup uses the released Westfall pin and labels game-file evidence", async () => {
  const question = dungeonQuestion("Where is the Deadmines entrance?");
  expect(question).toEqual({ name: "the Deadmines", topic: "visit" });
  const answer = await dungeonAnswer(question!);
  expect(answer?.text).toMatch(/\*\*Westfall \d+\.\d, \d+\.\d\*\*/);
  expect(answer?.text).toMatch(/Open map pin\]\(\/map\?zone=1436&x=/);
  expect(answer?.text).toContain("Game files, unconfirmed");
  expect(answer?.text).toContain("Interior dungeon map unavailable");
  expect(answer?.text).not.toContain("Edwin VanCleef");
  expect(answer?.pages).toEqual(["https://everloot.app/database/instances/36-deadmines"]);
});

test("boss names are a separate answer with the database's own boss list", async () => {
  const answer = await dungeonAnswer({ name: "Deadmines", topic: "bosses" });
  expect(answer?.text).toContain("Edwin VanCleef");
  expect(answer?.text).toContain("/database/instances/36-deadmines#bosses");
  expect(dungeonQuestion("Where does Linen Cloth drop in Deadmines?")).toBeNull();
});

test("Spanish dungeon replies and suggested questions keep the same dungeon and source", async () => {
  const typed = "¿Dónde está la entrada de Deadmines?";
  const question = dungeonQuestion(typed);
  expect(question).toEqual({ name: "Deadmines", topic: "visit", spanish: true });
  const answer = await dungeonAnswer(question!);
  expect(answer?.text).toContain("La entrada de **Deadmines** está en **Westfall**");
  expect(answer?.text).toContain("Archivos del juego, sin confirmar");
  expect(answer?.text).toContain("[Ver ubicación en el mapa](/map?zone=1436&x=");
  expect(answer?.pages).toEqual(["https://everloot.app/database/instances/36-deadmines"]);
  const suggested = followUpOptions(answer!.steps, true);
  expect(suggested.heading).toBe("Más sobre la mazmorra");
  expect(suggested.choices.map(({ question: next }) => dungeonQuestion(next))).toEqual(["bosses", "loot", "quests"].map((topic) => ({ topic, name: "Deadmines", spanish: true })));
  expect(composerSuggestion({ role: "assistant", at: "", ...answer! }, typed)).toEqual({ text: "¿Cuáles son los jefes de Deadmines?", spanish: true });
  const starter = await dungeonAnswer(dungeonQuestion("¿Cuáles son los jefes de Shadowfang Keep?")!);
  expect(starter?.text).toContain("**Jefes de Shadowfang Keep**");
});
