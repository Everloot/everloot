// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import OpenLinkedPart from "./OpenLinkedPart";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let unmount = () => {};
afterEach(() => { act(() => unmount()); document.body.innerHTML = ""; window.location.hash = ""; });

function show() {
  document.body.innerHTML = '<a href="#part-2">two</a><details id="part-1"></details><details id="part-2"></details><div id="root"></div>';
  const root = createRoot(document.getElementById("root")!);
  unmount = () => root.unmount();
  act(() => root.render(<OpenLinkedPart />));
}
const isOpen = (id: string) => (document.getElementById(id) as HTMLDetailsElement).open;

test("a contents link opens its part only, again after the reader closed it", () => {
  show();
  expect(isOpen("part-2")).toBe(false);
  document.querySelector("a")!.click();
  expect([isOpen("part-1"), isOpen("part-2")]).toEqual([false, true]);
  (document.getElementById("part-2") as HTMLDetailsElement).open = false;
  document.querySelector("a")!.click();
  expect(isOpen("part-2")).toBe(true);
});

test("an address that names a part opens it", () => {
  window.location.hash = "#part-1";
  show();
  expect(isOpen("part-1")).toBe(true);
});
