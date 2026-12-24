// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BundleRows, OpenOnInvalid } from "./bundle-fields";

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const rows = (filled: number) => <BundleRows filled={filled}>
  {[1, 2, 3].map((n) => <fieldset key={n}><input type="hidden" name={`hidden${n}`} /><input name={`item${n}`} /></fieldset>)}
</BundleRows>;

test("each press adds one blank bundle, puts the cursor in it, and the button goes when there are no more", () => {
  act(() => root.render(rows(1)));
  expect(document.activeElement).toBe(document.body);
  container.querySelector<HTMLInputElement>("input[name=item1]")!.value = "3357";
  for (const n of [2, 3]) {
    act(() => container.querySelector("button")!.click());
    expect(container.querySelectorAll("fieldset")).toHaveLength(n);
    expect((document.activeElement as HTMLInputElement).name).toBe(`item${n}`);
  }
  expect(container.querySelector("button")).toBeNull();
  expect(container.querySelector<HTMLInputElement>("input[name=item1]")!.value).toBe("3357");
});

test("filled bundles all show, and there is always one", () => {
  act(() => root.render(rows(3)));
  expect(container.querySelectorAll("fieldset")).toHaveLength(3);
  act(() => root.render(<div key="none">{rows(0)}</div>));
  expect(container.querySelectorAll("fieldset")).toHaveLength(1);
});

test("a value the browser refuses opens the closed section it is in", () => {
  act(() => root.render(<form><OpenOnInvalid><details><summary>Prices</summary><input name="entry" pattern="[0-9]+" defaultValue="x" /></details></OpenOnInvalid></form>));
  expect(container.querySelector("details")!.open).toBe(false);
  act(() => { container.querySelector("form")!.checkValidity(); });
  expect(container.querySelector("details")!.open).toBe(true);
});
