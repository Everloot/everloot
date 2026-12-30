// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import SaleReport from "./sale-report";

test("opens a local file, shows the selected recipe's sales, switches cycles and clears the report", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const now = Date.parse("2026-11-28T12:00:00Z") / 1000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(now * 1000);
  try {
    await act(async () => root.render(<SaleReport initialName="Cloth" />));
    const input = div.querySelector("input")!;
    Object.defineProperty(input, "files", { value: [{
      size: 300,
      text: async () => `EverlootDB = { ledger = { sales = {
        { itemName = "Cloth", status = "paid", total = 720, at = ${now - 1} },
        { itemName = "Ore", status = "paid", total = 880, at = ${now - 1} },
      } } }`,
    }] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(div.querySelector("select")?.value).toBe("Cloth");
    expect(div.querySelector("tbody")?.textContent).toContain("Cloth");
    // The product picks the hours; the ranking keeps every product.
    expect(div.querySelector("tbody")?.textContent).toContain("Ore");
    const button = (label: string) => [...div.querySelectorAll("button")].find(b => b.textContent === label)!;
    await act(async () => button("Since weekly reset").click());
    expect(div.textContent).toContain("This file has no current weekly reset time.");
    await act(async () => button("This month").click());
    expect(div.querySelector("tbody")?.textContent).toContain("Cloth");
    await act(async () => button("Clear report").click());
    expect(div.querySelector("table")).toBeNull();
    expect(document.activeElement).toBe(div.querySelector("input"));
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    div.remove();
    fetchSpy.mockRestore();
    clock.mockRestore();
  }
});

test("a dropped file is read like a chosen one, and the file path can wrap on a phone", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  try {
    await act(async () => root.render(<SaleReport />));
    expect(div.textContent).not.toContain("Everloot SavedVariables");
    const path = [...div.querySelectorAll("code")].find((c) => c.textContent!.startsWith("WTF/"))!;
    expect(path.className).toContain("[overflow-wrap:anywhere]");
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files: [{
      size: 200,
      text: async () => `EverlootDB = { ledger = { sales = { { itemName = "Cloth", status = "paid", total = 720, at = ${Math.floor(Date.now() / 1000) - 1} } } } }`,
    }] } });
    await act(async () => { div.querySelector("[data-drop-zone]")!.dispatchEvent(drop); });
    expect(drop.defaultPrevented).toBe(true);
    expect(div.querySelector("tbody")?.textContent).toContain("Cloth");
    expect(div.textContent).toContain("Choose another file");
  } finally {
    await act(async () => root.unmount());
    div.remove();
  }
});

async function opened(sales: string, props: { initialName?: string } = {}) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(<SaleReport {...props}><input data-typed /></SaleReport>));
  const typed = div.querySelector<HTMLInputElement>("[data-typed]")!;
  typed.value = "linen";
  const input = div.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { value: [{ size: 300, text: async () => `EverlootDB = { ledger = { sales = { ${sales} } } }` }] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  return { div, typed, close: async () => { await act(async () => root.unmount()); div.remove(); } };
}
const paid = (name: string, at: number, notice = at) => `{ itemName = "${name}", status = "paid", total = 100, at = ${at}, noticeAt = ${notice} },`;

test("reading a file keeps what was typed beside it, and the drop area shrinks but still takes a file", async () => {
  const { div, typed, close } = await opened(paid("Cloth", Math.floor(Date.now() / 1000) - 1));
  try {
    expect(div.querySelector("[data-typed]")).toBe(typed);
    expect(typed.value).toBe("linen");
    expect(div.textContent).not.toContain("Drop your Everloot.lua here");
    expect(div.textContent).toContain("The file is read in this tab and stays on your device.");
    const over = new Event("dragover", { bubbles: true, cancelable: true });
    Object.defineProperty(over, "dataTransfer", { value: { types: ["Files"] } });
    // Anywhere in the bar counts, the privacy line included.
    const privacy = [...div.querySelectorAll("p")].find((p) => p.textContent!.includes("stays on your device"))!;
    await act(async () => { privacy.dispatchEvent(over); });
    expect(over.defaultPrevented).toBe(true);
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files: [{
      size: 200, text: async () => `EverlootDB = { ledger = { sales = { ${paid("Ore", Math.floor(Date.now() / 1000) - 1)} } } }`,
    }] } });
    await act(async () => { privacy.dispatchEvent(drop); });
    expect(div.querySelector("tbody")?.textContent).toContain("Ore");
    expect(div.querySelector("tbody")?.textContent).not.toContain("Cloth");
  } finally { await close(); }
});

test("ten products show first, with the one the player came for wherever it ranks", async () => {
  const at = Math.floor(Date.now() / 1000) - 1;
  const many = Array.from({ length: 12 }, (_, i) => paid(`Item ${String(i).padStart(2, "0")}`, at).repeat(2)).join("") + paid("Zeal", at);
  const { div, close } = await opened(many, { initialName: "Zeal" });
  try {
    const names = () => [...div.querySelectorAll("tbody th")].map((th) => th.textContent);
    expect(names()).toHaveLength(11);
    expect(names().at(-1)).toBe("Zeal");
    // Looking at another product's hours does not take it off the list.
    const hours = div.querySelector("select")!;
    await act(async () => { hours.value = "Item 03"; hours.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(names().at(-1)).toBe("Zeal");
    const more = [...div.querySelectorAll("button")].find((b) => b.textContent === "Show all 13 products")!;
    await act(async () => more.click());
    expect(names()).toHaveLength(13);
    expect(more.getAttribute("aria-expanded")).toBe("true");
  } finally { await close(); }
});

test("a chosen product with no payout in the cycle is said, beside the ranking", async () => {
  const { div, close } = await opened(paid("Ore", Math.floor(Date.now() / 1000) - 1), { initialName: "Cloth" });
  try {
    expect(div.textContent).toContain("No confirmed auction payouts for Cloth collected in this cycle.");
    expect(div.querySelector("tbody")?.textContent).toContain("Ore");
    const hours = div.querySelector("select")!;
    await act(async () => { hours.value = ""; hours.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(div.textContent).toContain("No confirmed auction payouts for Cloth collected in this cycle.");
  } finally { await close(); }
});

test("the hours chart marks a peak only when there is one, and is left out with no notices", async () => {
  const day = 86_400, noon = Math.floor(Date.now() / 1000 / day) * day - day + 12 * 3600;
  const bars = (div: HTMLElement) => div.querySelectorAll("[data-peak-chart] .bg-accent").length;
  const one = await opened([noon, noon + 60, noon - day].map((t) => paid("Cloth", t)).join(""));
  expect(bars(one.div)).toBe(1);
  expect(one.div.textContent).toContain("12:00–13:00 UTC · 3 sale notices across 2 days");
  await one.close();
  const few = await opened(paid("Cloth", noon));
  expect(few.div.querySelector("[data-peak-chart]")).not.toBeNull();
  expect(bars(few.div)).toBe(0);
  await few.close();
  const none = await opened(paid("Cloth", noon - 60 * day));
  expect(none.div.querySelector("[data-peak-chart]")).toBeNull();
  await none.close();
});
