import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

// 248690 is a crate in the committed client-crates.json. The names are made up.
const NAMES: [number, string][] = [[248690, "Synthetic Crate"], [6240, "Expert Craftsman's Writ: Synthetic Vest"], [6270, "Synthetic Pattern"]];

vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: vi.fn(async () => ({ uploads: 0, dataAsOf: "2026-11-26T00:00:00.000Z", records: [] })) },
}));
vi.mock("@/lib/shown-item-names", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/shown-item-names")>();
  return {
    ...real,
    loadShownNames: async () => ({
      ...(await real.loadShownNames()),
      matched: {
        version: "1.60.1.71139", wiki: { name: "Warcraft Wiki", url: "" },
        names: new Map(NAMES.map(([id, name]) => [id, { name, color: "#ffffff", wikiPage: null, source: "files" as const }])),
      },
    }),
  };
});
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, useRouter: () => ({ push: () => {} }) }));

import ItemPage from "./page";

const page = async (id: number) => renderToStaticMarkup(await ItemPage({ params: Promise.resolve({ id: String(id) }) }));

test("a crate's and a writ's page link their delivery cost, filled in; another item's page does not", async () => {
  for (const id of [248690, 6240]) {
    expect(await page(id), String(id)).toMatch(new RegExp(`<a href="/tools/professions/delivery-cost\\?entryItem=${id}[^"]*">Work out the delivery cost</a>`));
  }
  expect(await page(6270)).not.toContain("delivery-cost");
});
