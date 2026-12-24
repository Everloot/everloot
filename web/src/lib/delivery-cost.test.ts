import { expect, test } from "vitest";
import { tools, toolHref } from "@/data/tools";
import { CLIENT_CRATES } from "@/data/game-data/client-crates";
import { trailFor } from "@/lib/breadcrumbs";
import { deliveryCostHref } from "@/lib/delivery-cost";
import sitemap from "@/lib/site-sitemap";

const PATH = "/tools/professions/delivery-cost";

test("a crate the files list and an item named as a crate or writ link to their cost; nothing else does", () => {
  for (const id of Object.keys(CLIENT_CRATES.crates)) expect(deliveryCostHref(Number(id))).toBe(`${PATH}?entryItem=${id}`);
  expect(deliveryCostHref(1, "Waylaid Crate: Example Goods")).toBe(`${PATH}?entryItem=1`);
  expect(deliveryCostHref(2, "Expert Craftsman's Writ: Example Gloves")).toBe(`${PATH}?entryItem=2`);
  expect(deliveryCostHref(2, "Craftsman’s Writ")).toBe(`${PATH}?entryItem=2`);
  for (const name of [undefined, null, "Sealed Writ", "Writ of Example", "Crate of Example Goods", "constructor"]) expect(deliveryCostHref(3, name), String(name)).toBeNull();
});

test("the menu, the page's trail and the sitemap know it by one name and address", async () => {
  const tool = tools.find((t) => toolHref(t) === PATH)!;
  expect(tool).toMatchObject({ group: "Tools", title: "Delivery cost", shortTitle: "Delivery cost" });
  expect(trailFor(PATH)!.at(-1)).toEqual({ name: "Delivery cost", path: PATH });
  expect((await sitemap())!.filter((entry) => entry.url.endsWith(PATH))).toHaveLength(1);
});
