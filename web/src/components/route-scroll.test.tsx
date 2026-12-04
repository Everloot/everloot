// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import DocumentBoundary from "./DocumentBoundary";
import Link from "./Link";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("next/link", () => ({
  default: ({ href, children, onNavigate }: {
    href: string;
    children: ReactNode;
    onNavigate?: (event: { preventDefault(): void }) => void;
  }) => <a href={href} onClick={(event) => { event.preventDefault(); onNavigate?.(event); }}>{children}</a>,
}));

let root: Root;
const scrollMain = vi.fn();

beforeEach(() => {
  route.pathname = "/";
  window.history.replaceState({}, "", "/");
  document.body.innerHTML = '<header></header><main id="main-content"><div id="test-root"></div></main>';
  const main = document.querySelector("main")!;
  main.scrollIntoView = scrollMain;
  vi.spyOn(main, "getBoundingClientRect").mockReturnValue({ top: -15 } as DOMRect);
  vi.spyOn(document.querySelector("header")!, "getBoundingClientRect").mockReturnValue({ bottom: 45 } as DOMRect);
  root = createRoot(document.querySelector("#test-root")!);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  scrollMain.mockClear();
  document.body.innerHTML = "";
});

function renderLink(href: string, scroll?: boolean) {
  return act(async () => root.render(<DocumentBoundary><Link href={href} scroll={scroll}>Next page</Link></DocumentBoundary>));
}

test("a new page link brings the covered start of main into view after the route changes", async () => {
  await renderLink("/tools/legacy");
  document.querySelector("a")!.click();
  expect(scrollMain).not.toHaveBeenCalled();

  route.pathname = "/tools/legacy";
  await renderLink("/tools/legacy");
  expect(scrollMain).toHaveBeenCalledOnce();
});

test.each([
  { href: "/tools/legacy#build" },
  { href: "/tools/legacy", scroll: false },
  { href: "/tools/legacy", backOrForward: true },
])("fragment, scroll opt-out, and history navigation use their own scroll behavior ($href)", async ({ href, scroll, backOrForward }) => {
  await renderLink(href, scroll);
  document.querySelector("a")!.click();
  if (backOrForward) window.dispatchEvent(new PopStateEvent("popstate"));
  route.pathname = "/tools/legacy";
  await renderLink(href, scroll);
  expect(scrollMain).not.toHaveBeenCalled();
});
