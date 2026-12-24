import type { BodyBlock } from "./lore";

/** One closed part of a long article: `label` is the part's own opening words, since the archive kept no headings. */
export interface LorePart { id: string; label: string; blocks: BodyBlock[] }

/** An article up to this many words is shown whole. */
const LONG = 900;
/** What a long article keeps open: whole paragraphs until this many words. */
const INTRO = 150;
/** A closed part's usual size, and the most parts a contents list has to hold. */
const PART = 500;
const MOST_PARTS = 12;
const LABEL = 48;

const textOf = (block: BodyBlock) => (block.type === "p" ? block.text : block.items.join(" "));
const wordsIn = (blocks: readonly BodyBlock[]) => blocks.reduce((sum, block) => sum + textOf(block).split(/\s+/).filter(Boolean).length, 0);

/** The first words of a part, cut between words. */
function openingWords(block: BodyBlock): string {
  const text = (block.type === "p" ? block.text : block.items[0] ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= LABEL) return text;
  const cut = text.slice(0, LABEL + 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 0 ? space : LABEL).replace(/[\s,;:.]+$/, "")}…`;
}

/**
 * A long article as its introduction and the closed parts after it; a short one has no parts. Every block is in
 * exactly one place, in the order the archive has it. A part starts at a paragraph, so a list stays with the
 * paragraph that introduces it.
 */
export function foldBody(blocks: readonly BodyBlock[]): { intro: BodyBlock[]; parts: LorePart[] } {
  const total = wordsIn(blocks);
  if (total <= LONG) return { intro: [...blocks], parts: [] };

  let end = 0;
  while (end < blocks.length && (wordsIn(blocks.slice(0, end)) < INTRO || blocks[end]!.type !== "p")) end += 1;
  const intro = blocks.slice(0, end);
  const rest = blocks.slice(end);

  const size = Math.max(PART, Math.ceil(wordsIn(rest) / MOST_PARTS));
  const groups: BodyBlock[][] = [];
  for (const block of rest) {
    const last = groups.at(-1);
    if (!last || (block.type === "p" && wordsIn(last) >= size)) groups.push([block]);
    else last.push(block);
  }
  // A short tail joins the part before it.
  if (groups.length > 1 && wordsIn(groups.at(-1)!) < size / 3) groups.at(-2)!.push(...groups.pop()!);
  return { intro, parts: groups.map((group, i) => ({ id: `part-${i + 1}`, label: openingWords(group[0]!), blocks: group })) };
}
