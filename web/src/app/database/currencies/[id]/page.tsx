import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { collectionsBuild, currencyEntries, currencyHref } from "@/lib/collectibles";
import { parseSegment } from "@/lib/completion-lists";
import { loadSiteAssets } from "@/lib/game-assets";
import { CollectiblePage, collectibleMetadata, FILES_NAME } from "../../collectible-page";
import { neighbours } from "../../short-page";

export const dynamic = "force-dynamic";

/** The site's own tool about a currency, by its id. */
const TOOLS: Record<number, { href: string; name: string }> = {
  3402: { href: "/tools/professions/delivery-cost", name: "What a delivery costs to make" },
};

/**
 * What is missing about each currency. The game's own text, shown above the box, already says part of the answer, so
 * each line asks only for what that text leaves out.
 */
const NEEDS: Record<number, readonly string[]> = {
  515: ["Which games and favors award it, and how many tickets each gives.", "What it buys, and from whom."],
  1792: ["How many points a kill gives.", "Which items it buys, from whom and for how many points."],
  3402: ["How to earn it, and how much each delivery gives.", "What the two trading organizations give for it."],
  3468: ["Which tasks in Gadgetzan give it, and how many points each task or battleground is worth.", "Which items each PvP Rank unlocks."],
  3469: ["How to earn it.", "Which goblin towns take it, and what it buys there."],
};
/** A currency a later build adds, before its text has been read. */
const NEEDS_UNREAD = ["Anything the text above leaves out about earning or spending it."];

type Props = { params: Promise<{ id: string }> };

const entryOf = (segment: string) => {
  const id = parseSegment(segment);
  return id === null ? undefined : currencyEntries()?.find((c) => c.id === id);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const currency = entryOf((await props.params).id);
  if (!currency) return { robots: { index: false, follow: true } };
  const cap = currency.max ? ` with a cap of ${currency.max.toLocaleString("en-US")}` : "";
  return collectibleMetadata({ name: currency.name, kind: "currency", path: currencyHref(currency.id, currency.name), about: `${currency.name}, a ${currency.category} currency in WoW: Forever${cap}.` });
}

export default async function CurrencyPage(props: Props) {
  const { id: segment } = await props.params;
  const currency = entryOf(segment);
  if (!currency) notFound();
  const path = currencyHref(currency.id, currency.name);
  if (`/database/currencies/${segment}` !== path) permanentRedirect(path);
  const assets = await loadSiteAssets();
  const cap = currency.max?.toLocaleString("en-US");
  const summary = [
    `A ${currency.category} currency in WoW: Forever.`,
    "No player report confirms currencies yet.",
    `The game files list it${cap ? `, with a cap of ${cap}` : ", with no cap"}.`,
    FILES_NAME,
  ];
  const currencies = currencyEntries() ?? [];
  return (
    <CollectiblePage
      list="/database/currencies" path={path} name={currency.name} kind="Currency" id={currency.id}
      icon={assets?.currencyIcons.get(currency.id)}
      meta={[currency.category, cap ? `maximum ${cap}` : "no maximum in the files"]}
      lead={currency.description && <p>{currency.description}</p>}
      // The files give a currency its text, category and cap; none gives amounts, vendors or prices, so its page is a short one.
      short={{
        needs: NEEDS[currency.id] ?? NEEDS_UNREAD,
        more: { heading: "More currencies", tool: TOOLS[currency.id], links: neighbours(currencies, (c) => c.id === currency.id).map((c) => ({ href: currencyHref(c.id, c.name), name: c.name })), all: { href: "/database/currencies", name: "All currencies" } },
      }}
      facts={[
        { label: "Category", value: currency.category },
        { label: "Cap", value: cap ?? "None in the files", numeric: Boolean(cap) },
        { label: "Build", value: collectionsBuild() ?? "Unrecorded", numeric: true },
      ]}
      summary={summary}
    />
  );
}
