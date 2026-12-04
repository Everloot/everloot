import { expect, test } from "vitest";
import { loadCatalog } from "@/lib/talents/catalogs";
import { importPlan } from "@/lib/talents/import";
import { validateOrder } from "@/lib/talents/order";
import { pointsAtLevel } from "@/lib/talents/rules";
import { buildConversation, buildFollowUps } from "./build-questions";
import { furyLevelingPlan } from "./fury-plan";

test("the level 40 Fury answer opens in the calculator with all 31 points and a legal spend order", async () => {
  const answer = await buildConversation("Plan a level 40 Fury warrior", []);
  expect(answer?.text).toContain("31 points");
  expect(answer?.text).toContain("Bloodthirst");
  const url = /\((\/tools\/talents\/warrior#plan=[^)]+)\)/.exec(answer?.text ?? "")?.[1];
  expect(url).toBeTruthy();
  const catalog = await loadCatalog("warrior");
  const imported = importPlan(catalog, url!);
  expect(imported).toMatchObject({ ok: true, minLevel: 40, report: { problems: [] } });
  if (!imported.ok || !imported.set.order) throw new Error("The calculator did not load a spend order.");
  expect(imported.set.order).toHaveLength(31);
  expect(validateOrder(catalog, imported.set.ranks, imported.set.order)).toEqual({ ok: true });
});

test("both leveling routes use the available points and keep the previous levels when extended", async () => {
  const catalog = await loadCatalog("warrior");
  for (const weapon of ["dual-wield", "two-handed"] as const) {
    const full = furyLevelingPlan(catalog, catalog.rules.maxLevel, weapon);
    expect(full?.order).toHaveLength(pointsAtLevel(catalog, catalog.rules.maxLevel));
    for (const level of [10, 20, 30, 40, 50]) {
      const set = furyLevelingPlan(catalog, level, weapon);
      expect(set?.order).toEqual(full?.order?.slice(0, pointsAtLevel(catalog, level)));
    }
  }
});

test("Chat asks for a missing level and changes weapon without asking for the level again", async () => {
  const first = (await buildConversation("Can you plan a Fury warrior build?", []))!;
  expect(first.text).toContain("What level");
  expect(buildFollowUps(first.steps)).toContainEqual({ label: "Level 40", question: "Level 40" });
  const leveling = (await buildConversation("40", first.steps))!;
  expect(leveling.text).toContain("Dual Wield Specialization");
  const other = (await buildConversation("I'm using a two-hander", leveling.steps))!;
  expect(other.text).toContain("Level 40 Fury Warrior · Two-handed");
  expect(other.text).not.toContain("Dual Wield Specialization");
  expect(other.text).not.toContain("Furious Precision");
  expect(await buildConversation("What is the price of Linen Cloth?", leveling.steps)).toBeNull();
});

test("asking what people play identifies the evidence gap without substituting a recommendation", async () => {
  const answer = (await buildConversation("What is the most played level 40 Fury Warrior build?", []))!;
  expect(answer.text).toContain("no published talent pick rates");
  expect(buildFollowUps(answer.steps)[0]?.label).toBe("Show a suggested build");
  expect(answer.text).not.toContain("#plan=");
});
