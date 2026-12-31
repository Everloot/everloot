import { expect, test } from "vitest";
import { dropRatePair } from "../src/drop-rate-question.js";

const pair = { item: "Moonlit Ration", source: "Tallowfang" };

test.each([
  "Did Tallowfang drop Moonlit Ration?",
  "Does Tallowfang drop Moonlit Ration?",
  "Did Tallowfang ever drop Moonlit Ration?",
  "Did Tallowfang drop Moonlit Ration ever?",
  "¿Soltó Tallowfang un Moonlit Ration?",
  "¿Suelta Tallowfang un Moonlit Ration?",
  "¿Soltó Tallowfang alguna vez un Moonlit Ration?",
  "¿Soltó Tallowfang un Moonlit Ration alguna vez?",
])("%s reads the named observation pair", (question) => {
  expect(dropRatePair(question)).toEqual({ ...pair, observation: "recorded" });
});

test.each([
  "Did Tallowfang drop Moonlit Ration in current build?",
  "Does Tallowfang drop Moonlit Ration in the current version?",
  "Did Tallowfang ever drop Moonlit Ration in this build?",
  "Did Tallowfang drop Moonlit Ration in the current patch?",
  "¿Suelta Tallowfang un Moonlit Ration en la versión actual?",
  "¿Suelta Tallowfang un Moonlit Ration en el parche actual?",
])("%s asks about the current build", (question) => {
  expect(dropRatePair(question)).toEqual({ ...pair, observation: "current-build" });
});

test.each([
  "Did Tallowfang recently drop Moonlit Ration?",
  "Did Tallowfang drop Moonlit Ration anymore?",
  "Did Tallowfang drop Moonlit Ration often?",
  "Did Tallowfang sometimes drop Moonlit Ration?",
  "Did Tallowfang drop Moonlit Ration on patch 11.2?",
  "Did Tallowfang drop Moonlit Ration during the raid?",
  "¿Soltó Tallowfang un Moonlit Ration a veces?",
  "¿Soltó Tallowfang un Moonlit Ration ayer?",
  "Est-ce que Tallowfang lâche Moonlit Ration ?",
])("%s does not read an unscoped observation pair", (question) => {
  expect(dropRatePair(question)).toBeNull();
});

test("keeps quoted names ending in a word used as a modifier", () => {
  expect(dropRatePair('Did "Keeper Ever" ever drop "Ration Ever"?')).toEqual({
    item: "Ration Ever", source: "Keeper Ever", observation: "recorded",
  });
});

test("still reads the French drop-rate question", () => {
  expect(dropRatePair("À quelle fréquence Tallowfang lâche Moonlit Ration ?")).toEqual(pair);
});
