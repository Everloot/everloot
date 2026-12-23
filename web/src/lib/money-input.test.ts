import { expect, test } from "vitest";
import { MONEY_PATTERN, parseMoney } from "./money-input";

test.each([
  ["1g 27s", 12_700], ["1g27s2c", 12_702], ["1G 2C", 10_002], ["27 s", 2_700], ["0g", 0], ["250s", 25_000],
  ["12700", 12_700], ["0", 0], [" 5c ", 5], ["99999g 99s 99c", 999_999_999],
])("%s is %i copper", (text, copper) => expect(parseMoney(text)).toBe(copper));

test.each(["", "-12", "-1g", "1.5g", "1g 27", "27s 1g", "1g 1g", "g", "1 2", "gold", "1234567890", "99999g 9999s"])(
  "%j is not a price", (text) => expect(parseMoney(text)).toBeNull());

test("the browser's field pattern is a valid one, compiled the way a browser does", () => {
  const field = new RegExp(`^(?:${MONEY_PATTERN})$`, "v");
  for (const text of ["1g 27s 2c", "12700", "5S"]) expect(field.test(text), text).toBe(true);
  for (const text of ["-12", "1g 27", "abc"]) expect(field.test(text), text).toBe(false);
});
