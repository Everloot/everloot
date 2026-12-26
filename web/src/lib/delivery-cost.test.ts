// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { tools, toolHref } from "@/data/tools";
import { CLIENT_CRATES } from "@/data/game-data/client-crates";
import { trailFor } from "@/lib/breadcrumbs";
import { deliveryCostHref } from "@/lib/delivery-cost";
import sitemap from "@/lib/site-sitemap";
import { uploadStore } from "@/lib/upload-store";
import DeliveryCostPage from "@/app/tools/professions/delivery-cost/page";

const PATH = "/tools/professions/delivery-cost";

test("a crate the files list and an item named as a crate or writ link to their cost; nothing else does", () => {
  for (const id of Object.keys(CLIENT_CRATES.crates)) expect(deliveryCostHref(Number(id))).toMatch(new RegExp(`^${PATH}\\?entryItem=${id}&item1=`));
  expect(deliveryCostHref(1, "Waylaid Crate: Example Goods")).toBe(`${PATH}?entryItem=1`);
  expect(deliveryCostHref(2, "Expert Craftsman's Writ: Example Gloves")).toBe(`${PATH}?entryItem=2`);
  expect(deliveryCostHref(2, "Craftsman’s Writ")).toBe(`${PATH}?entryItem=2`);
  for (const name of [undefined, null, "Sealed Writ", "Writ of Example", "Crate of Example Goods", "constructor"]) expect(deliveryCostHref(3, name), String(name)).toBeNull();
});

test("the calculator opens with every bundle of the linked crate filled in, and a writ with its ID alone", async () => {
  vi.spyOn(uploadStore, "loadMarket").mockRejectedValue(new Error("no market here"));
  const opened = async (href: string) => {
    const searchParams = Promise.resolve(Object.fromEntries(new URL(href, "https://example.com").searchParams));
    const document = new DOMParser().parseFromString(renderToStaticMarkup(await DeliveryCostPage({ searchParams })), "text/html");
    return (name: string) => document.querySelector<HTMLInputElement>(`input[name=${name}]`)?.value ?? "";
  };
  for (const [id, { bundles }] of Object.entries(CLIENT_CRATES.crates)) {
    const value = await opened(deliveryCostHref(Number(id))!);
    expect(value("entryItem")).toBe(id);
    expect(bundles.map((_, i) => [value(`item${i + 1}`), value(`quantity${i + 1}`)]), id).toEqual(bundles.map(([item, quantity]) => [String(item), String(quantity)]));
  }
  const writ = await opened(deliveryCostHref(6240, "Craftsman's Writ: Example")!);
  expect([writ("entryItem"), writ("item1"), writ("quantity1")]).toEqual(["6240", "", ""]);
});

test("the menu, the page's trail and the sitemap know it by one name and address", async () => {
  const tool = tools.find((t) => toolHref(t) === PATH)!;
  expect(tool).toMatchObject({ group: "Tools", title: "Delivery cost", shortTitle: "Delivery cost" });
  expect(trailFor(PATH)!.at(-1)).toEqual({ name: "Delivery cost", path: PATH });
  expect((await sitemap())!.filter((entry) => entry.url.endsWith(PATH))).toHaveLength(1);
});
