import { formatCopper } from "@kb/profession-path";

/**
 * A price a player types: "1g 27s 2c" with any of the three parts left out, or a plain number of copper. Also the
 * `pattern` of the text field, so the browser and the server accept the same text: spaces around it are fine, and the
 * digits allowed keep every match at or under 999,999,999 copper (99,999g 99s 99c), so there is no second limit to
 * check. Each run of spaces can match in one place only, which keeps a long bad text from a link quick to refuse.
 */
export const MONEY_PATTERN = String.raw`\s*(?:(\d{1,9})\s*(?:[cC]\s*)?|(\d{1,7})\s*[sS]\s*(?:(\d{1,2})\s*[cC]\s*)?|(\d{1,5})\s*[gG]\s*(?:(\d{1,2})\s*[sS]\s*)?(?:(\d{1,2})\s*[cC]\s*)?)`;
const MONEY = new RegExp(`^(?:${MONEY_PATTERN})$`);

/** The typed price in copper, or null when it does not read as one. */
export function parseMoney(text: string): number | null {
  const match = MONEY.exec(text);
  if (!match) return null;
  const [copper, silver, silverCopper, gold, goldSilver, goldCopper] = match.slice(1).map((part) => Number(part ?? 0));
  return copper + silver * 100 + silverCopper + gold * 10_000 + goldSilver * 100 + goldCopper;
}

/** A price as text, for a list a player copies: a loss keeps its minus sign and every coin. Pages draw `Coins`. */
export const moneyLabel = (copper: number) => `${copper < 0 ? "−" : ""}${formatCopper(Math.round(Math.abs(copper)))}`;
