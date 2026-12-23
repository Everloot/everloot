import { tipLine, tooltipMoney, type Metal } from "@/lib/tip-line";

const METALS: Metal[] = ["gold", "silver", "copper"];

/**
 * Flat coin artwork for the three metals (the served asset manifest has no currency art), drawn once per page by
 * the root layout. Each coin carries its metal's letter (g, s, c), so the metal reads without the colour.
 */
export function CoinSprite() {
  return <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute", overflow: "hidden" }}>
    {METALS.map((metal) => (
      <symbol key={metal} id={`coin-${metal[0]}`} viewBox="0 0 12 12">
        <circle cx="6" cy="6" r="5.5" style={{ fill: `rgb(var(--coin-${metal}))` }} />
        <text x="6" y="8.6" textAnchor="middle" fontSize="8" fontWeight="700" style={{ fill: "rgb(var(--tooltip))" }}>{metal[0]}</text>
      </symbol>
    ))}
  </svg>;
}

/** One coin: a reference to the sprite's drawing, so a table of prices does not repeat the artwork in every cell. */
export function Coin({ metal }: { metal: Metal }) {
  return <svg aria-hidden="true" className="coin"><use href={`#coin-${metal[0]}`} /></svg>;
}

/**
 * A formatted price keeps its text for assistive technology and uses coins visually. A zero coin is left out, as the
 * game prints a price ("2s 0c" shows as 2s); a price of nothing keeps its one coin (0c).
 */
export function CoinText({ text }: { text: string }) {
  const parsed = tipLine(`Sell Price: ${text.replace(/^-/, "")}`);
  if (parsed.kind !== "price") return text;
  const nonZero = parsed.coins.filter((c) => c.amount > 0);
  const coins = nonZero.length ? nonZero : parsed.coins.slice(-1);
  return <span className="whitespace-nowrap tabular-nums">
    <span className="sr-only">{text.startsWith("-") ? "minus " : ""}{coins.map((c) => `${grouped(c.amount)} ${c.metal}`).join(" ")}</span>
    <span aria-hidden="true">{text.startsWith("-") && "-"}{coins.map((c, i) => <span key={c.metal}>{i > 0 && " "}{grouped(c.amount)}<Coin metal={c.metal} /></span>)}</span>
  </span>;
}

/** Thousands grouped, so a lifetime total like 1,234,567g reads at a glance; silver and copper never reach 1,000. */
const grouped = (n: number) => n.toLocaleString("en-US");

/**
 * A price in coins, leaving out a coin that is zero as the game's tooltips and vendor window print a price
 * ("1s", "1g 1c"; tooltipMoney in lib/tip-line.ts). Nothing at all is "0c".
 */
export default function Coins({ copper }: { copper: number | null }) {
  if (copper === null) return <span className="font-sans">unrecorded</span>;
  const value = Math.round(Math.abs(copper));
  return <CoinText text={`${copper < 0 && value > 0 ? "-" : ""}${value > 0 ? tooltipMoney(value) : "0c"}`} />;
}

/** Money inside a prose answer retains its line breaks and surrounding words. */
export function MoneyText({ text }: { text: string }) {
  return text.split(/(-?(?:\d+g )?(?:\d+s )?\d+c)\b/g).map((part, i) => <CoinText key={i} text={part} />);
}
