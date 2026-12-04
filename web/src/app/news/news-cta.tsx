import { Card } from "@/components/ui";
import type { Block, Inline } from "@kb/wiki/page";
import { InlineText, type TextContext } from "../wiki/wiki-text";

/** A news action is authored as a quote beginning with [!CTA]. Its links use the usual Markdown rules. */
export function newsCtaContent(block: Block): Inline[] | null {
  if (block.type !== "quote") return null;
  const [first, ...rest] = block.inline;
  if (first?.kind !== "text" || !first.text.startsWith("[!CTA] ")) return null;
  return [{ ...first, text: first.text.slice("[!CTA] ".length) }, ...rest];
}

export function NewsCta({ inline, ctx }: { inline: Inline[]; ctx: TextContext }) {
  return (
    <Card data-news-cta padding="custom" className="px-4 py-3 sm:px-5 sm:py-4">
      <p className="[&>a]:my-1 [&>a]:inline-flex [&>a]:min-h-10 [&>a]:items-center [&>a]:rounded-control [&>a]:border [&>a]:border-edge [&>a]:px-3 [&>a]:text-sm [&>a]:font-semibold [&>a]:!no-underline [&>a:hover]:border-accent [&>a:hover]:!text-accent">
        <InlineText inline={inline} ctx={ctx} />
      </p>
    </Card>
  );
}
