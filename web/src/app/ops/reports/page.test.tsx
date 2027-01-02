import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const { authorize, held } = vi.hoisted(() => ({ authorize: vi.fn(), held: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "cf-access-jwt-assertion": "fixture" }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/ops/access", () => ({ authorizeOps: authorize }));
vi.mock("@/lib/ops/game-reports", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/ops/game-reports")>()), heldReports: held }));
import ReportTriagePage, { dynamic, fetchCache, metadata } from "./page";

const REPORT = { id: "0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e11", createdAt: "2026-12-19T12:00:00Z", area: "addon", tool: "everloot-window",
  what: "The window closed by itself after a scan.", steps: "open, scan", statusBlock: "v0.3.16" };

beforeEach(() => { authorize.mockReset(); held.mockReset(); });

it("denies anonymous and agent principals before reading any report", async () => {
  for (const principal of [null, { kind: "agent", id: "fixture" }]) {
    authorize.mockResolvedValue(principal);
    await expect(ReportTriagePage()).rejects.toThrow("NOT_FOUND");
  }
  expect(held).not.toHaveBeenCalled();
  expect(authorize.mock.calls[0][1]).toBe("human");
  expect(dynamic).toBe("force-dynamic");
  expect(fetchCache).toBe("force-no-store");
  expect(metadata.robots).toEqual({ index: false, follow: false, nocache: true });
});

it("shows an operator the held reports with both decisions", async () => {
  authorize.mockResolvedValue({ kind: "human", id: "fixture" });
  held.mockResolvedValue([REPORT]);
  const html = renderToStaticMarkup(await ReportTriagePage());
  expect(html).toContain("The window closed by itself after a scan.");
  expect(html).toContain("File as an issue");
  expect(html).toContain("Dismiss");
});

it("says the store could not be read rather than showing an empty queue", async () => {
  authorize.mockResolvedValue({ kind: "human", id: "fixture" });
  held.mockResolvedValue(null);
  const html = renderToStaticMarkup(await ReportTriagePage());
  expect(html).toContain("could not be read");
  expect(html).not.toContain("No reports are waiting");
});
