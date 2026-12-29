// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import BugReport, { BugReportButton } from "./BugReport";

let path = "/database/items/19019";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
let container: HTMLDivElement;
let root: Root;
const render = (iconOnly = false) => act(async () => root.render(<><BugReportButton iconOnly={iconOnly} /><BugReport /></>));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  path = "/database/items/19019";
  window.history.replaceState(null, "", `${path}?key=secret#private`);
  // jsdom has no native dialog behavior; browser verification covers the focus trap and Escape.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="Report a problem"]')!;
const dialog = () => container.querySelector("dialog")!;
const open = async () => { trigger().focus(); await act(async () => trigger().click()); };
const report = () => new URL(container.querySelector<HTMLAnchorElement>('a[href^="https://github.com/Everloot/everloot/issues/new?"]')!.href);

test("visible bug control opens a named dialog with support alternatives", async () => {
  expect(trigger().querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(dialog().open).toBe(false);
  await open();
  expect(dialog().open).toBe(true);
  expect(dialog().getAttribute("aria-labelledby")).toBe("bug-report-heading");
  expect(dialog().textContent).toContain("GitHub account");
  expect(dialog().querySelector('a[href="https://discord.gg/9CKsbHTRu3"]')).not.toBeNull();
  expect(dialog().querySelector('a[href="mailto:hello@everloot.app"]')).not.toBeNull();
  for (const a of dialog().querySelectorAll('a[target="_blank"]')) expect(a.getAttribute("rel")).toContain("noreferrer");
});

test("the first action is the site's own report form, prefilled with the public page, and a private page sends none", async () => {
  await open();
  const here = container.querySelector<HTMLAnchorElement>('a[href^="/report?"]')!;
  expect(here.textContent).toBe("Report it here");
  expect(new URL(here.href, "https://everloot.app").searchParams.get("page")).toBe("https://everloot.app/database/items/19019");
  expect(here.href).not.toMatch(/secret|private/);
  path = "/settings";
  window.history.replaceState(null, "", path);
  await render();
  await open();
  expect(new URL(container.querySelector<HTMLAnchorElement>('a[href^="/report?"]')!.href, "https://everloot.app").searchParams.get("page")).toBe("");
});

test("prepares the existing bug form with the public page, excluding query and fragment", async () => {
  await open();
  expect(report().searchParams.get("template")).toBe("bug-report.yml");
  expect(report().searchParams.get("page")).toBe("https://everloot.app/database/items/19019");
  expect(report().href).not.toMatch(/secret|private/);
  expect(dialog().textContent).toContain("https://everloot.app/database/items/19019");
});

test.each(["/chat/private-conversation", "/settings", "/account/connect/secret", "/tools/builds/private-id", "/sign-in", "/sign-up", "/reset-password", "/desktop/connect", "/invite/private-token"])("omits the private URL on %s", async (route) => {
  path = route;
  window.history.replaceState(null, "", `${path}?token=secret#key`);
  await render();
  await open();
  expect(report().searchParams.get("page")).toBe("Private page (URL omitted)");
  expect(report().href).not.toContain(encodeURIComponent(route));
});

test("closing restores focus and the previous body scroll style, keeping the report unsubmitted", async () => {
  document.body.style.overflow = "auto";
  await open();
  expect(document.body.style.overflow).toBe("hidden");
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Close problem report"]')!.click());
  expect(dialog().open).toBe(false);
  expect(document.activeElement).toBe(trigger());
  expect(document.body.style.overflow).toBe("auto");
  document.body.style.overflow = "";
});

test("Tab and Shift+Tab wrap between the dialog's first and last controls", async () => {
  await open();
  const first = dialog().querySelector<HTMLButtonElement>("button")!;
  const last = dialog().querySelector<HTMLAnchorElement>('a[href^="mailto:"]')!;
  first.focus();
  await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(last);
  await act(async () => last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
  expect(document.activeElement).toBe(first);
});

test("a page change closes the dialog and the next report uses the new page", async () => {
  await open();
  path = "/map";
  window.history.replaceState(null, "", path);
  await render();
  expect(dialog().open).toBe(false);
  await open();
  expect(report().searchParams.get("page")).toBe("https://everloot.app/map");
});

test("the icon-only control stays named and gets focus back after a pointer click that did not focus it", async () => {
  await render(true);
  expect(trigger().textContent).toBe("");
  expect(trigger().title).toBe("Report a problem");
  expect(trigger().querySelector("svg")).not.toBeNull();
  await act(async () => trigger().click());
  expect(dialog().open).toBe(true);
  expect(report().searchParams.get("page")).toBe("https://everloot.app/database/items/19019");
  await act(async () => dialog().close());
  expect(document.activeElement).toBe(trigger());
});
