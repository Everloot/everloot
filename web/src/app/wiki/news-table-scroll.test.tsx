// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { parsePage } from "@kb/wiki/page";
import { WikiBlock, type TextContext } from "./wiki-text";

test("only an overflowing news table explains how to reach its remaining columns", async () => {
  const block = parsePage("---\nid: 1\n---\n| Item | Catches |\n|---|---|\n| Fish | 7 |").blocks[0];
  const ctx: TextContext = { tokens: new Map(), pages: () => null };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(async () => root.render(<><WikiBlock block={block} ctx={{ ...ctx, newsTables: true }} /><WikiBlock block={block} ctx={ctx} /></>));
    const [news, wiki] = container.querySelectorAll<HTMLElement>('[role="region"]');
    let width = 350;
    for (const region of [news, wiki]) {
      Object.defineProperty(region, "clientWidth", { get: () => width });
      Object.defineProperty(region, "scrollWidth", { get: () => 500 });
    }
    const resize = () => act(async () => window.dispatchEvent(new Event("resize")));

    await resize();
    const description = news.getAttribute("aria-describedby");
    expect(document.getElementById(description ?? "")?.textContent ?? "").toContain("Scroll sideways for more columns");
    expect(news.tabIndex).toBe(0);
    expect(wiki.hasAttribute("aria-describedby")).toBe(false);

    width = 500;
    await resize();
    expect(news.hasAttribute("aria-describedby")).toBe(false);
    expect(container.textContent).not.toContain("Scroll sideways for more columns");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
