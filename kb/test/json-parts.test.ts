import { expect, test } from "vitest";
import { jsonBuffer, jsonBytes, jsonParts } from "../src/json-parts.js";

const values: Record<string, object> = {
  empty: {},
  nested: { a: { b: { c: { d: [1, 2, { e: null }] } } }, f: "text", g: false, h: 0 },
  "empty objects and arrays": { a: {}, b: [], c: { d: {} } },
  "left-out properties": { a: undefined, b: { c: undefined }, d: 1, e: undefined },
  "integer keys come first": { b: 1, 2589: { z: 1, 10: 2 }, 7: 3 },
  "keys and text that need escapes": { 'quo"te\\': { "Größe 銀月 🐉": "line\nbreak \u2028 \ud800" } },
  "numbers JSON has no form for": { a: NaN, b: { c: Infinity, d: -0 } },
  "an array at the top": [1, { a: 2 }],
};

test.each(Object.entries(values))("the parts are JSON.stringify's bytes: %s", (_name, value) => {
  const whole = JSON.stringify(value);
  for (let levels = 0; levels <= 5; levels++) {
    expect([...jsonParts(value, levels)].join("")).toBe(whole);
    expect(jsonBytes(value, levels)).toBe(Buffer.byteLength(whole));
    expect(Buffer.from(jsonBuffer(value, levels)).toString()).toBe(Buffer.from(whole).toString());
  }
});

test("a wrong size is refused, never a cut or padded body", () => {
  expect(() => jsonBuffer({ a: 1 }, 1, 3)).toThrow(/expected 3/);
  expect(() => jsonBuffer({ a: 1 }, 1, 9)).toThrow(/expected 9/);
});
