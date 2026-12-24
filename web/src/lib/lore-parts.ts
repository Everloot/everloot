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

/** The first words of a part, cut between words; a list whose first item is short goes on to the next ones. */
function openingWords(block: BodyBlock): string {
  const text = (block.type === "p" ? block.text : block.items.join(" · ")).replace(/\s+/g, " ").trim();
  if (text.length <= LABEL) return text;
  const cut = text.slice(0, LABEL + 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 0 ? space : LABEL).replace(/[\s,;:.·]+$/, "")}…`;
}

/**
 * Whether a part may start at `blocks[at]`: a paragraph, or a list that follows another list when no paragraph comes
 * within the next `reach` words (an archive page can be lists from top to bottom).
 */
function canStart(blocks: readonly BodyBlock[], at: number, reach: number): boolean {
  if (blocks[at]!.type === "p") return true;
  if (blocks[at - 1]?.type !== "ul") return false;
  let words = 0;
  for (let i = at; i < blocks.length && words < reach; i += 1) {
    if (blocks[i]!.type === "p") return false;
    words += wordsIn([blocks[i]!]);
  }
  return words >= reach;
}

/** The parts' labels, with the part number on each one another part shares. */
function distinctLabels(labels: readonly string[]): string[] {
  const seen = new Map<string, number>();
  for (const label of labels) seen.set(label.toLowerCase(), (seen.get(label.toLowerCase()) ?? 0) + 1);
  return labels.map((label, i) => (label && seen.get(label.toLowerCase()) === 1 ? label : `${label} (part ${i + 1})`.trim()));
}

/**
 * A long article as its introduction and the closed parts after it; a short one has no parts. Every block is in
 * exactly one place, in the order the archive has it. A part starts at a paragraph, so a list stays with the
 * paragraph that introduces it; only a long run of lists is split between two of them.
 */
export function foldBody(blocks: readonly BodyBlock[]): { intro: BodyBlock[]; parts: LorePart[] } {
  const total = wordsIn(blocks);
  if (total <= LONG) return { intro: [...blocks], parts: [] };

  let end = 0;
  while (end < blocks.length && (wordsIn(blocks.slice(0, end)) < INTRO || !canStart(blocks, end, INTRO))) end += 1;
  const intro = blocks.slice(0, end);
  const rest = blocks.slice(end);

  const size = Math.max(PART, Math.ceil(wordsIn(rest) / MOST_PARTS));
  const groups: BodyBlock[][] = [];
  for (const [i, block] of rest.entries()) {
    const last = groups.at(-1);
    if (!last || (wordsIn(last) >= size && canStart(rest, i, size / 2))) groups.push([block]);
    else last.push(block);
  }
  // A short tail joins the part before it.
  if (groups.length > 1 && wordsIn(groups.at(-1)!) < size / 3) groups.at(-2)!.push(...groups.pop()!);
  const labels = distinctLabels(groups.map((group) => openingWords(group[0]!)));
  return { intro, parts: groups.map((group, i) => ({ id: `part-${i + 1}`, label: labels[i]!, blocks: group })) };
}
