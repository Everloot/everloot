/**
 * A price a player types: "1g 27s 2c" with any of the three parts left out, or a plain number of copper.
 * Also the `pattern` of the text field, so the browser and the server accept the same text.
 */
export const MONEY_PATTERN = String.raw`\d{1,9}|(?=\d)(?:(\d{1,5})\s*[gG])?\s*(?:(\d{1,7})\s*[sS])?\s*(?:(\d{1,9})\s*[cC])?`;
const MONEY = new RegExp(`^(?:${MONEY_PATTERN})$`);
const MAX_COPPER = 999_999_999;

/** The typed price in copper, or null when it does not read as one. */
export function parseMoney(text: string): number | null {
  const match = MONEY.exec(text.trim());
  if (!match) return null;
  const [all, gold, silver, copper] = match;
  const total = gold || silver || copper ? Number(gold ?? 0) * 10_000 + Number(silver ?? 0) * 100 + Number(copper ?? 0) : Number(all);
  return total <= MAX_COPPER ? total : null;
}
