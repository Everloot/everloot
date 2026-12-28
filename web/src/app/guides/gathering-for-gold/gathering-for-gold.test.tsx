import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import { HERB_IDS } from "@/lib/farming";
import GatheringForGold, { generateMetadata } from "./page";
import { GATHERING_GOLD_REVIEW } from "./review";

const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("the reviewed page names its reviewer and asks to be indexed", () => {
  expect(GATHERING_GOLD_REVIEW).toEqual({ by: "Everloot", on: "2026-12-04" });
  expect(generateMetadata().robots).toEqual({ index: true, follow: true });
});

test("the page links each gathering page and lists every herb, with no price of its own", async () => {
  const html = renderToStaticMarkup(await GatheringForGold());
  const text = visible(html);
  expect(text).toContain("Reviewed by Everloot on Dec 4, 2026.");
  expect(text).toContain("Fishing reports carry no skill.");
  for (const slug of ["herbalism", "mining", "skinning", "fishing"]) expect(html).toContain(`href="/tools/professions/${slug}/gathering"`);
  for (const id of HERB_IDS) expect(html).toContain(`data-herb="${id}"`);
  // Prices load in the browser for the chosen house; the server render names none.
  expect(text).not.toMatch(/\d+g \d+s/);
  expect(text).toContain("keep 5% of a sale and the neutral house keeps 15%");
});
