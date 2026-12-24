// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import MarketTiming from "./market-timing";

let div: HTMLDivElement;
let root: Root;
const asked: string[] = [];
let search: () => Response | Promise<Response>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  asked.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    asked.push(String(url));
    return String(url).startsWith("/search/suggest") ? search() : new Response("", { status: 503 });
  });
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(async () => {
  await act(async () => root.unmount());
  div.remove();
  vi.restoreAllMocks();
});

async function type(text: string) {
  const input = div.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit(text: string) {
  await type(text);
  await act(async () => { div.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}
const timing = () => asked.filter((url) => url.includes("/timing?"));
const row = (id: number, label: string) => ({ type: "item", id, label, href: `/database/items/${id}`, quality: 1 });
const found = (...results: unknown[]) => () => Response.json({ results });

test("an item's exact name opens its timing without an ID", async () => {
  search = found(row(2589, "Linen Cloth"), row(1, "Bolt of Linen Cloth"));
  await act(async () => root.render(<MarketTiming initialItem={null} />));
  await submit("linen cloth");
  expect(asked[0]).toBe("/search/suggest?q=linen%20cloth&in=item");
  expect(timing()).toHaveLength(1);
  expect(timing()[0]).toContain("item=2589");
});

test("the name box says where a typed name goes, before anything is sent", async () => {
  await act(async () => root.render(<MarketTiming initialItem={null} />));
  const note = document.getElementById(div.querySelector("input")!.getAttribute("aria-describedby")!);
  expect(note?.textContent).toBe("A name you type is sent to Everloot’s item search. Your sales file still stays in this tab.");
  expect(asked.filter((url) => url.startsWith("/search/suggest"))).toEqual([]);
});

test("a part of a name lists the items to pick from; two with one name show their IDs", async () => {
  search = found(row(10, "Made-up Cloth"), row(11, "Made-up Cloth"));
  await act(async () => root.render(<MarketTiming initialItem={null} />));
  await submit("made-up cloth");
  expect(timing()).toHaveLength(0);
  const picks = [...div.querySelectorAll("li button")] as HTMLButtonElement[];
  expect(picks.map((b) => b.textContent)).toEqual(["Made-up ClothItem 10", "Made-up ClothItem 11"]);
  await act(async () => picks[1].click());
  expect(timing()[0]).toContain("item=11");
  expect(div.querySelector("li button")).toBeNull();
});

test("an ID still works, and a search with no answer or a failure says so", async () => {
  search = found();
  await act(async () => root.render(<MarketTiming initialItem={null} />));
  await submit("zzz");
  expect(div.textContent).toContain("No item found for “zzz”.");
  search = () => new Response("", { status: 500 });
  await submit("linen");
  expect(div.textContent).toContain("Item names could not be searched right now.");
  asked.length = 0;
  await submit("2589");
  expect(asked.every((url) => !url.startsWith("/search/suggest"))).toBe(true);
  expect(timing()[0]).toContain("item=2589");
});

test("a late answer never replaces words typed since", async () => {
  let answer!: (res: Response) => void;
  search = () => new Promise<Response>((resolve) => { answer = resolve; });
  await act(async () => root.render(<MarketTiming initialItem={null} />));
  await submit("linen cloth");
  expect(div.textContent).toContain("Finding the item…");
  await type("peacebloom");
  expect(div.textContent).not.toContain("Finding the item…");
  await act(async () => answer(Response.json({ results: [row(2589, "Linen Cloth")] })));
  expect(div.querySelector("input")!.value).toBe("peacebloom");
  expect(timing()).toHaveLength(0);
});
