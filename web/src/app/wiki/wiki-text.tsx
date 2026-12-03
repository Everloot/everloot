import Link from "@/components/Link";
import EntityLink from "@/components/EntityLink";
import { Fragment, type ReactNode } from "react";
import { itemIdFromWikiHref, tokenKey, type TokenTarget } from "@/lib/wiki-names";
import { wikiHref, type Block, type Inline, type WikiPage } from "@/lib/wiki";
import { inlineText, MARKDOWN_LINK, wikiLinkTarget } from "@kb/wiki/page";
import NewsTableScroll from "./news-table-scroll";

/**
 * What a page needs to draw its text: the entity tokens' names and links, and the pages a `[[slug]]` or a Markdown
 * link into the wiki may link to.
 */
export interface TextContext {
  tokens: Map<string, TokenTarget>;
  pages: (slug: string) => WikiPage | null;
  /** Whether a Markdown link may be drawn; one that may not stands as its words alone. A guide's page refuses links
   *  to guides that are not published. Without it, every link is drawn but one to a wiki page that is not published. */
  linkable?: (href: string) => boolean;
  newsTables?: boolean;
}

// The Markdown a text run may carry: [text](an https address or a /path), **bold**, *emphasis* or _emphasis_. The link
// form is the page check's, so the check reads every link this draws.
const MARKS = new RegExp(String.raw`${MARKDOWN_LINK.source}|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\b_([^_\n]+)_\b`, "g");

function marked(text: string, key: string, ctx: TextContext): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKS)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}.${m.index}`;
    // A link into the wiki is drawn only to a published page; to any other its words stand alone, as a [[slug]]'s do.
    // So is a link the page refuses.
    const slug = m[1] ? wikiLinkTarget(m[2]) : null;
    if ((slug !== null && !ctx.pages(slug)) || (m[1] && ctx.linkable && !ctx.linkable(m[2]))) out.push(m[1]);
    else if (m[1]) {
      const id = itemIdFromWikiHref(m[2]);
      const target = id === null ? undefined : ctx.tokens.get(tokenKey("item", id));
      if (id !== null && (target?.icon || target?.quality)) {
        out.push(<EntityLink key={k} kind="item" id={id} name={m[1]} icon={target.icon} quality={target.quality} inline />);
      } else {
        out.push(m[2].startsWith("/") ? <Link key={k} href={m[2]}>{m[1]}</Link> : <a key={k} href={m[2]} rel="noopener">{m[1]}</a>);
      }
    }
    else if (m[3]) out.push(<strong key={k}>{m[3]}</strong>);
    else out.push(<em key={k}>{m[4] ?? m[5]}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function InlineText({ inline, ctx }: { inline: Inline[]; ctx: TextContext }) {
  return (
    <>
      {inline.map((t, i) => {
        if (t.kind === "text") return <Fragment key={i}>{marked(t.text, String(i), ctx)}</Fragment>;
        if (t.kind === "entity") {
          const key = tokenKey(t.entity, t.id);
          const target = ctx.tokens.get(key);
          if (!target) return null;
          if (!target.href) return <span key={i}>{target.name}</span>;
          if (t.entity === "item" && (target.icon || target.quality)) {
            return <EntityLink key={i} kind="item" id={t.id} name={target.name} icon={target.icon} quality={target.quality} data-wiki-token={key} inline />;
          }
          return <Link key={i} href={target.href} data-wiki-token={key}>{target.name}</Link>;
        }
        const page = ctx.pages(t.slug);
        return page ? <Link key={i} href={wikiHref(page.slug)} data-wiki-link={page.slug}>{page.title}</Link> : <span key={i}>{t.slug.replace(/-/g, " ")}</span>;
      })}
    </>
  );
}

export function WikiBlock({ block, ctx }: { block: Block; ctx: TextContext }) {
  switch (block.type) {
    case "heading":
      return <h3 className="text-base font-semibold text-fg">{block.text}</h3>;
    case "quote": {
      const [first, ...rest] = block.inline;
      const callout = first?.kind === "text" ? /^\[!(TIP|NOTE)\] /.exec(first.text) : null;
      if (callout && first.kind === "text") {
        const label = callout[1] === "TIP" ? "Tip" : "Note";
        const inline = [{ ...first, text: first.text.slice(callout[0].length) }, ...rest];
        return (
          <div role="note" aria-label={label} className="rounded-card border border-line border-l-4 border-l-accent bg-panel px-4 py-3 sm:px-5">
            <p className="text-sm font-semibold text-accent">{label}</p>
            <p className="mt-1"><InlineText inline={inline} ctx={ctx} /></p>
          </div>
        );
      }
      return <blockquote className="rounded-r-card border-l-4 border-edge bg-panel px-4 py-3 text-fg-2 sm:px-5"><InlineText inline={block.inline} ctx={ctx} /></blockquote>;
    }
    case "list":
      return <ul>{block.items.map((item, i) => <li key={i}><InlineText inline={item} ctx={ctx} /></li>)}</ul>;
    case "table":
      return <WikiTable block={block} ctx={ctx} />;
    default:
      return <p><InlineText inline={block.inline} ctx={ctx} /></p>;
  }
}

/**
 * A pipe table: a real <table> with a header row and an optional <caption>. The wrapper scrolls sideways (and takes
 * keyboard focus, so a keyboard can scroll it) when the columns are wider than the article, so a wide drop-rate table
 * never pushes the page wider than a phone. Columns keep a minimum width rather than squeezing into the measure.
 */
function WikiTable({ block, ctx }: { block: Extract<Block, { type: "table" }>; ctx: TextContext }) {
  // The region's name is the caption as plain words: no link or emphasis marks, no tokens.
  const label = (block.caption && inlineText(block.caption, "").replace(MARKDOWN_LINK, "$1").replace(/\*\*?|\b_|_\b/g, "").trim()) || "Table";
  const data = ctx.newsTables ? block.rows.map((row) => row.map((cell) => inlineText(cell).trim())) : [];
  const columns = ctx.newsTables ? block.header.map((header, i) => {
    const values = data.map((row) => row[i]).filter(Boolean);
    if (/\b(?:share|rate|percent(?:age)?)\b|%/i.test(inlineText(header)) && values.some((value) => share(value) !== null)) return "share";
    if (values.length && values.every((value) => /^\d[\d,.]*(?:\s*(?:%|[\u2013-]\s*\d[\d,.]*%?|(?:of|or) \d[\d,.]*))?(?: each)?$/.test(value))) return "numeric";
    return "text";
  }) : [];
  const align = (column: string | undefined) => column === "share" || column === "numeric" ? "whitespace-nowrap text-right tabular-nums" : "";
  const table = (
    <table className={`min-w-full border-collapse text-left text-sm ${ctx.newsTables ? "leading-relaxed" : ""}`.trim()}>
      {block.caption && <caption className={`caption-top text-left text-muted ${ctx.newsTables ? "border-b border-line px-3 py-2" : "pb-2"}`}><InlineText inline={block.caption} ctx={ctx} /></caption>}
      <thead>
        <tr className={ctx.newsTables ? "bg-panel" : undefined}>
          {block.header.map((cell, i) => <th key={i} scope="col" className={`whitespace-nowrap border-b border-line px-3 py-2 font-semibold text-fg ${align(columns[i])}`.trim()}><InlineText inline={cell} ctx={ctx} /></th>)}
        </tr>
      </thead>
      <tbody>
        {block.rows.map((row, r) => (
          <tr key={r} className={ctx.newsTables ? "group" : undefined}>
            {row.map((cell, c) => {
              const column = columns[c];
              const rate = column === "share" ? share(data[r][c]) : null;
              return (
                <td key={c} className={ctx.newsTables ? `border-b border-line px-3 py-2.5 align-top group-last:border-b-0 ${column === "text" ? "min-w-[10rem]" : align(column)}` : "min-w-[7rem] border-b border-line px-3 py-2 align-top"}>
                  <InlineText inline={cell} ctx={ctx} />
                  {rate !== null && <span aria-hidden="true" className="mt-1.5 block h-1 min-w-14 rounded-full bg-line"><span className="block h-full rounded-full bg-accent" style={{ width: `${rate}%` }} /></span>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return ctx.newsTables ? <NewsTableScroll label={label}>{table}</NewsTableScroll> : (
    <div data-wiki-table role="region" aria-label={label} tabIndex={0} className="max-w-full overflow-x-auto">{table}</div>
  );
}

/** Only exact percentages get a bar. Empty cells, ranges and qualified values remain text. */
function share(value: string): number | null {
  if (!/^\d+(?:\.\d+)?%$/.test(value)) return null;
  const number = Number(value.slice(0, -1));
  return number <= 100 ? number : null;
}
