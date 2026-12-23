import { expect, test } from "vitest";
import { MONEY_PATTERN, moneyLabel, parseMoney } from "./money-input";

/** The text field's own check, compiled the way a browser does. */
const field = new RegExp(`^(?:${MONEY_PATTERN})$`, "v");

test.each([
  ["1g 27s", 12_700], ["1g27s2c", 12_702], ["1G 2C", 10_002], ["27 s", 2_700], ["0g", 0], ["250s", 25_000],
  ["12700", 12_700], ["0", 0], [" 5c ", 5], ["99999g 99s 99c", 999_999_999],
  [" 1g 27s ", 12_700], ["9999999s 99c", 999_999_999], ["999999999c", 999_999_999],
])("%j is %i copper, and the field takes it", (text, copper) => {
  expect(parseMoney(text)).toBe(copper);
  expect(field.test(text)).toBe(true);
});

test.each(["", "-12", "-1g", "1.5g", "1g 27", "27s 1g", "1g 1g", "g", "1 2", "gold", "1234567890", "99999g 9999s", "99999g 100s", `1g${" ".repeat(38)}x`])(
  "%j is not a price, and the field refuses it", (text) => {
    expect(parseMoney(text)).toBeNull();
    expect(field.test(text)).toBe(false);
  });

test("a very long bad text is refused at once", () => {
  const start = performance.now();
  expect(parseMoney(`1g${" ".repeat(20_000)}x`)).toBeNull();
  expect(performance.now() - start).toBeLessThan(1_000);
});

test("a copied loss keeps its sign and every coin", () => {
  expect([-140, 140, -12_702, 0].map(moneyLabel)).toEqual(["\u22121s 40c", "1s 40c", "\u22121g 27s 2c", "0c"]);
});
