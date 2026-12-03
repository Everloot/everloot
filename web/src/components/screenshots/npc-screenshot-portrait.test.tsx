// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import NpcScreenshotPortrait from "./NpcScreenshotPortrait";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

async function render(response: Response) {
  const fetchGallery = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchGallery);
  await act(async () => root.render(<NpcScreenshotPortrait id={12033} name="Wulan" />));
  return fetchGallery;
}

test("shows an approved NPC photo with credit and a full-size link", async () => {
  const id = "0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e11";
  const fetchGallery = await render(Response.json({ screenshots: [{ id, author: "thrall", width: 1920, height: 1080 }] }));
  expect(fetchGallery).toHaveBeenCalledWith("/screenshots?type=npc&id=12033", expect.objectContaining({ credentials: "omit" }));
  expect(container.querySelector('a[aria-label="View full-size screenshot of Wulan"]')?.getAttribute("href")).toBe(`/screenshots/file/${id}`);
  expect(container.querySelector('img[alt="Screenshot of Wulan"]')?.getAttribute("src")).toBe(`/screenshots/file/${id}`);
  expect(container.querySelector("figcaption")?.textContent).toBe("@thrall");
});

test.each([Response.json({ screenshots: [] }), new Response(null, { status: 404 })])(
  "leaves no placeholder when no public screenshot is available (%s)",
  async (response) => {
    await render(response);
    expect(container.childElementCount).toBe(0);
  },
);
