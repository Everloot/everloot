// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BlizzardMarket } from "@/lib/blizzard-houses";
import { MarketPicker } from "./market-picker";

const US110: BlizzardMarket = { region: "us", house: 110 };
let box: HTMLDivElement, root: Root;
const submit = vi.fn();
const show = (market: BlizzardMarket | null) => act(() => root.render(<MarketPicker action="/somewhere" market={market} />));
const el = <T extends HTMLElement>(selector: string) => box.querySelector<T>(selector)!;
const button = () => box.querySelector('[data-market-submit=""]');
const choose = (value: string, how: "pointer" | "keyboard") => act(() => {
  const select = el<HTMLSelectElement>("select");
  select.dispatchEvent(how === "pointer" ? new Event("pointerdown", { bubbles: true }) : new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  submit.mockReset();
  HTMLFormElement.prototype.requestSubmit = submit;
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals(); });

test("a choice made with a pointer opens the market at once", async () => {
  await show(US110);
  expect(button()).toBeNull();
  await choose("111", "pointer");
  expect(submit).toHaveBeenCalledTimes(1);
  await act(() => { el("input[value=eu]").dispatchEvent(new Event("pointerdown", { bubbles: true })); el("input[value=eu]").click(); });
  expect(submit).toHaveBeenCalledTimes(2);
});

test("a choice made from the keyboard waits for the button", async () => {
  await show(US110);
  await choose("111", "keyboard");
  expect(submit).not.toHaveBeenCalled();
  expect(button()!.textContent).toBe("Show prices");
});

test("without a market both parts are asked for before anything opens", async () => {
  await show(null);
  expect(button()).not.toBeNull();
  expect(el<HTMLFormElement>("form").checkValidity()).toBe(false);
  await choose("111", "pointer");
  expect(submit).not.toHaveBeenCalled();
  await act(() => { el("input[value=eu]").dispatchEvent(new Event("pointerdown", { bubbles: true })); el("input[value=eu]").click(); });
  expect(submit).toHaveBeenCalledTimes(1);
});

test("coming back to the page shows the market it holds, not the one that was left for", async () => {
  await show(US110);
  await choose("111", "keyboard");
  await act(() => { window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); });
  expect(el<HTMLSelectElement>("select").value).toBe("110");
  expect(button()).toBeNull();
});

test("without JavaScript the form has its button and its plain address", () => {
  const html = renderToStaticMarkup(<MarketPicker action="/somewhere" market={US110} />);
  expect(html).toMatch(/<noscript><button type="submit"/);
  expect(html).toContain('method="get"');
  expect(html).toContain('action="/somewhere"');
});
