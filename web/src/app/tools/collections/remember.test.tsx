// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import RememberCharacter, { REMEMBERED_SLOT } from "./RememberCharacter";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const show = (install: string, character: string, view?: string) => act(() => root.render(<RememberCharacter install={install} character={character} {...(view ? { view } : {})} />));
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === text)!;

test("remembering stores the install and character in this browser, and forgetting removes them", () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  show("owner-install", "0a1b2c3d");
  const remember = button("Remember on this browser");
  remember.focus();
  act(() => remember.click());
  expect(JSON.parse(localStorage.getItem(REMEMBERED_SLOT)!)).toEqual({ install: "owner-install", character: "0a1b2c3d" });
  expect(container.textContent).toContain("Remembered on this browser.");
  expect(document.activeElement).toBe(button("Forget saved character"));
  act(() => button("Forget saved character").click());
  expect(localStorage.getItem(REMEMBERED_SLOT)).toBeNull();
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("with nothing chosen it links back to the remembered character", () => {
  localStorage.setItem(REMEMBERED_SLOT, JSON.stringify({ install: "owner-install", character: "0a1b2c3d" }));
  show("", "");
  const link = container.querySelector("a")!;
  expect(link.textContent).toBe("Open saved character");
  expect(link.getAttribute("href")).toBe("/tools/collections?install=owner-install&character=0a1b2c3d");
});

test("opening a saved character from a category keeps that category", () => {
  localStorage.setItem(REMEMBERED_SLOT, JSON.stringify({ install: "owner-install", character: "0a1b2c3d" }));
  show("", "", "achievements-quests");
  expect(container.querySelector("a")?.getAttribute("href")).toBe("/tools/collections?view=achievements-quests&install=owner-install&character=0a1b2c3d");
});

test("a blocked browser write or removal says what failed and leaves the saved state intact", () => {
  const store = Storage.prototype;
  show("owner-install", "0a1b2c3d");
  const write = vi.spyOn(store, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
  try {
    act(() => button("Remember on this browser").click());
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Could not remember");
  } finally { write.mockRestore(); }
  act(() => button("Remember on this browser").click());
  const remove = vi.spyOn(store, "removeItem").mockImplementation(() => { throw new Error("Blocked"); });
  try {
    act(() => button("Forget saved character").click());
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Could not forget");
    expect(button("Forget saved character")).toBeTruthy();
    expect(localStorage.getItem(REMEMBERED_SLOT)).not.toBeNull();
  } finally { remove.mockRestore(); }
});

test("with nothing chosen and nothing remembered it draws nothing", () => {
  show("", "");
  expect(container.innerHTML).toBe("");
});
