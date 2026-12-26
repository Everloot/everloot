// How the game lays out one line of an item tooltip, read from the plain-text line the site already has
// (item-names.ts writes them, the card API serves them). No imports, so the hover card does not bundle item-names.

/** The slot words the game prints on the left of the slot line, by InventoryType. */
export const SLOT: Record<number, string> = {
  1: "Head", 2: "Neck", 3: "Shoulder", 4: "Shirt", 5: "Chest", 6: "Waist", 7: "Legs", 8: "Feet", 9: "Wrist", 10: "Hands",
  11: "Finger", 12: "Trinket", 13: "One-Hand", 14: "Off Hand", 15: "Ranged", 16: "Back", 17: "Two-Hand", 18: "Bag", 19: "Tabard",
  20: "Chest", 21: "Main Hand", 22: "Off Hand", 23: "Held In Off-hand", 24: "Projectile", 25: "Thrown", 26: "Ranged", 28: "Relic",
};

/** The weapon and armour kinds the game prints on the right of the slot line, by subclass. */
export const WEAPON: Record<number, string> = {
  0: "Axe", 1: "Axe", 2: "Bow", 3: "Gun", 4: "Mace", 5: "Mace", 6: "Polearm", 7: "Sword", 8: "Sword", 10: "Staff",
  13: "Fist Weapon", 14: "Miscellaneous", 15: "Dagger", 16: "Thrown", 18: "Crossbow", 19: "Wand", 20: "Fishing Pole",
};
export const ARMOR: Record<number, string> = { 1: "Cloth", 2: "Leather", 3: "Mail", 4: "Plate", 6: "Shield", 7: "Libram", 8: "Idol", 9: "Totem" };

/** What joins the two halves of a slot line or a damage line in the plain text. */
export const PAIR = " · ";
/** What opens a set piece's line under the set's name in the plain text: the game indents it. */
export const PIECE = "  ";

export type Metal = "gold" | "silver" | "copper";

/**
 * One tooltip line as the game draws it:
 * - `pair`: two columns, slot left and kind right ("Head" / "Plate"), or damage left and speed right; on a spell card,
 *   cost left and range right, cast time left and cooldown right;
 * - `effect`: an Equip, Use or Chance on hit line, in the game's green;
 * - `yellow`: the item level, a named set ("Set: Name", or "Name (0/8)" over its pieces) and the quoted flavour text,
 *   in the game's yellow;
 * - `stat`: an armour, block, stat, resistance or damage per second line with its number, in the game's white; one
 *   still `[?]` stays neutral, like every placeholder;
 * - `piece`: a set piece's name under the set's name, indented; `bonus`: a set bonus, "(2) Set: …". Both in the
 *   game's grey for what is not active, as nobody's equipped pieces are known;
 * - `price`: the sell price, as coins;
 * - `plain`: everything else (binding, requirements), in the neutral colour. Whether a requirement is met
 *   depends on the character, which the site does not know, so none is drawn red.
 */
export type TipLine =
  | { kind: "pair"; left: string; right: string }
  | { kind: "effect" | "yellow" | "stat" | "piece" | "bonus" | "plain"; text: string }
  | { kind: "price"; label: string; coins: { metal: Metal; amount: number }[] };

const SLOTS = new Set(Object.values(SLOT));
const KINDS = new Set([...Object.values(WEAPON), ...Object.values(ARMOR)]);
/**
 * A weapon's damage lines while nobody has confirmed the numbers. The API and the exports keep the `[?]` marks; on
 * screen "[?] - [?] Damage" reads as a fault, so the cards say it in words. public/tooltips.js draws the same words.
 */
const UNREAD: ReadonlyMap<string, string> = new Map([
  ["[?] - [?] Damage", "Damage not confirmed yet"],
  ["([?] damage per second)", "Damage per second not confirmed yet"],
]);
/** A line, or a pair's left half, in the words the cards draw. */
export const drawnWords = (text: string) => UNREAD.get(text) ?? text;
/** The footnote on a weapon's damage opens with the mark its line no longer draws. */
export const drawnNote = (note: string) => note.replace(/^\[\?\] damage: /, "Damage: ");

const DAMAGE = /^(.+ Damage) · (Speed \d+\.\d\d)$/;
// A spell card's rows (lib/spell-card.ts tooltipRows): cost left and range right, cast time left and cooldown right.
const SPELL_RIGHT = /^(?:\d+(?:-\d+)? yd range|Melee Range|\d+(?:\.\d+)? (?:sec|min|hours?) cooldown)$/;
const EFFECT = /^(?:Equip|Use|Chance on hit): /;
// "Set: [?]" stands for a set name or set lines nobody has read; it stays neutral, like the other placeholders.
// A set heading counts the pieces worn: 0 on an item page, the character's own on an armory gear card.
const YELLOW = /^(?:Item Level \d+|Set: (?!\[\?\]$).+|(?!\[\?\] ).+ \(\d+\/\d+\)|".+")$/;
// A number players reported may still wait for a third install: the line says so after the value.
const UNCONFIRMED = String.raw`(?: \(unconfirmed, seen by \d+ players?\))?`;
const STAT = new RegExp(String.raw`^(?:[+-]\d+ [A-Z][A-Za-z ]*[a-z]|\d+ (?:Armor|Block)|\(\d+(?:\.\d)? damage per second\))${UNCONFIRMED}$`);
const BONUS = /^\(\d+\) Set: /;
// The full form ("1g 0s 0c") and the game's, with a zero coin left out ("10s", "1g 1c"); at least one coin.
const PRICE = /^(Sell Price:) (?=\d)(?:(\d+)g(?: |$))?(?:(\d+)s(?: |$))?(?:(\d+)c)?$/;

const ITEM_LEVEL = /^Item Level \d+$/;

/**
 * The order the site draws a card in: the game prints the item level directly under the name. The lines themselves
 * (item-names.ts, the card API, the hover card's script) keep the order they are served in, so only the screen moves
 * it. Every other line stays where it is.
 */
export function gameOrder(lines: readonly string[]): string[] {
  const at = lines.findIndex((l) => ITEM_LEVEL.test(l));
  return at > 0 ? [lines[at], ...lines.slice(0, at), ...lines.slice(at + 1)] : [...lines];
}

export function tipLine(line: string): TipLine {
  const damage = DAMAGE.exec(line);
  if (damage) return { kind: "pair", left: damage[1], right: damage[2] };
  const halves = line.split(PAIR);
  if (halves.length === 2 && ((SLOTS.has(halves[0]) && KINDS.has(halves[1])) || SPELL_RIGHT.test(halves[1]))) return { kind: "pair", left: halves[0], right: halves[1] };
  const price = PRICE.exec(line);
  if (price) {
    const coins = ([["gold", price[2]], ["silver", price[3]], ["copper", price[4]]] as const)
      .filter(([, n]) => n !== undefined)
      .map(([metal, n]) => ({ metal, amount: Number(n) }));
    return { kind: "price", label: price[1], coins };
  }
  if (EFFECT.test(line)) return { kind: "effect", text: line };
  if (line.startsWith(PIECE) && line.trim()) return { kind: "piece", text: line.slice(PIECE.length) };
  if (BONUS.test(line)) return { kind: "bonus", text: line };
  if (YELLOW.test(line)) return { kind: "yellow", text: line };
  if (STAT.test(line)) return { kind: "stat", text: line };
  return { kind: "plain", text: line };
}

/**
 * A price as the game's tooltip prints it: a coin that is zero is left out (GameTooltipMoneyFormat's zero display
 * mode is Collapse, so 10001 copper is "1g 1c" and 1000 is "10s"). Elsewhere the site keeps formatCopper's full form.
 */
export function tooltipMoney(copper: number): string {
  const parts = [[Math.floor(copper / 10000), "g"], [Math.floor((copper % 10000) / 100), "s"], [copper % 100, "c"]] as const;
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n}${unit}`).join(" ");
}
