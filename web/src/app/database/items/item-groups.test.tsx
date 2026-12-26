// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

// Names from the game files and what players have seen, so a list holds every group of the default order.
const lists = vi.hoisted(() => ({ files: new Map<number, string>(), seen: new Set<number>(), unreachable: false }));
vi.mock("@/lib/item-view", async (orig) => ({
  ...(await orig<typeof import("@/lib/item-view")>()),
  loadListNames: async () => ({
    agreed: new Map(), degraded: false, unreachable: false,
    matched: { names: { get: (id: number) => (lists.files.has(id) ? { name: lists.files.get(id)!, color: "#fff", wikiPage: null, source: "files" } : undefined), has: (id: number) => lists.files.has(id) } },
    named: { has: (id: number) => lists.files.has(id) },
    showsTip: (id: number) => lists.files.has(id),
  }),
  loadListSeen: async () => ({ seen: lists.seen, from: new Map(), unreachable: lists.unreachable }),
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/database/items",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (href: string) => { throw new Error(`NEXT_REDIRECT ${href}`); },
  useRouter: () => ({ push: () => {} }),
}));

import SubclassPage from "./[id]/[subclass]/page";
import { CLIENT_TAXONOMY, DEFAULT_GROUPS } from "@/lib/items";
import { PER_PAGE } from "../list-parts";

const type = CLIENT_TAXONOMY.subclasses.find((s) => s.slug === "two-handed-swords")!;
const ids = CLIENT_TAXONOMY.items.filter((r) => r[1] === type.classId && r[2] === type.id).map((r) => r[0]);

/** The table's rows in order: a heading as `# text`, an item by the name its link shows. */
async function rows(search: Record<string, string> = {}) {
  const html = renderToStaticMarkup(await SubclassPage({ params: Promise.resolve({ id: "weapons", subclass: "two-handed-swords" }), searchParams: Promise.resolve(search) }));
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("tbody tr")].map((tr) => {
    const heading = tr.querySelector("th");
    return heading ? `# ${heading.textContent}` : tr.querySelector("a")!.textContent!;
  });
}

beforeEach(() => {
  lists.files = new Map([[ids[0], "Ash"], [ids[1], "Birch"], [ids[2], "Alder"], [ids[3], "Cedar"]]);
  lists.seen = new Set([ids[0], ids[1]]);
  lists.unreachable = false;
});

test("a list says where its A to Z order starts over", async () => {
  expect(await rows()).toEqual([`# ${DEFAULT_GROUPS[0]}`, "Ash", "Birch", `# ${DEFAULT_GROUPS[1]}`, "Alder", "Cedar"]);
});

test("the items with no name are a group of their own when shown", async () => {
  lists.seen.add(ids[5]);
  const shown = await rows({ unnamed: "1" });
  expect(shown.slice(6, 9)).toEqual([`# ${DEFAULT_GROUPS[2]}`, `Item ${ids[5]}`, `# ${DEFAULT_GROUPS[3]}`]);
});

test("a later page names the group it opens in, though the page holds that one group alone", async () => {
  lists.files = new Map(ids.slice(0, PER_PAGE + 5).map((id, i) => [id, `Blade ${String(i).padStart(3, "0")}`]));
  const page = await rows({ page: "2" });
  expect(page[0]).toBe(`# ${DEFAULT_GROUPS[1]}`);
  expect(page.filter((r) => r.startsWith("#"))).toHaveLength(1);
});

test("one order all the way down has no headings: one group, a chosen sort, or a name search", async () => {
  expect((await rows({ sort: "name" }))).toEqual(["Alder", "Ash", "Birch", "Cedar"]);
  expect((await rows({ q: "a" })).some((r) => r.startsWith("#"))).toBe(false);
  lists.seen = new Set();
  expect(await rows()).toEqual(["Alder", "Ash", "Birch", "Cedar"]);
});

test("with the players' sightings out of reach, no item is called unseen", async () => {
  lists.seen = new Set();
  lists.unreachable = true;
  expect((await rows({ unnamed: "1" })).some((r) => r.startsWith("#"))).toBe(false);
});

test("each heading heads its own rows, and never calls an item with a tooltip name nameless", async () => {
  lists.seen.add(ids[5]);
  const html = renderToStaticMarkup(await SubclassPage({ params: Promise.resolve({ id: "weapons", subclass: "two-handed-swords" }), searchParams: Promise.resolve({ unnamed: "1" }) }));
  const bodies = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("tbody")];
  expect(bodies.map((body) => [...body.querySelectorAll("th")].map((th) => `${th.scope} ${th.textContent}`))).toEqual(DEFAULT_GROUPS.map((g) => [`rowgroup ${g}`]));
  expect(bodies.slice(0, 3).map((body) => body.querySelectorAll("tr").length - 1)).toEqual([2, 2, 1]);
  expect(DEFAULT_GROUPS.some((g) => /name/i.test(g))).toBe(false);
});
