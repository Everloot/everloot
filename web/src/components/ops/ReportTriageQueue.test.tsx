// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import ReportTriageQueue from "./ReportTriageQueue";

const report = (n: number) => ({ id: `0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e1${n}`, createdAt: "2026-12-19T12:00:00Z", area: "addon", tool: "everloot-window",
  what: `Report ${n}: the window closed by itself after a scan.`, steps: "", statusBlock: "" });
afterEach(() => vi.unstubAllGlobals());

/** A triage route whose answers the test releases one by one, so decisions overlap. */
function slowRoute() {
  const sent: { id: string; decision: string }[] = [];
  const release: (() => void)[] = [];
  vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { id: string; decision: string };
    sent.push(body);
    return new Promise<Response>((done) => release.push(() => done(Response.json({ decision: body.decision }))));
  }));
  return { sent, release };
}

async function mount() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(<ReportTriageQueue initial={[report(1), report(2)]} />));
  const rows = [...container.querySelectorAll("li")];
  const button = (row: number, label: string) => [...rows[row]!.querySelectorAll("button")].find((b) => b.textContent === label)!;
  return { container, root, button };
}

test("a decision on another row does not unlock a report whose first decision is still pending", async () => {
  const route = slowRoute();
  const { root, button } = await mount();
  await act(async () => button(0, "File as an issue").click());
  await act(async () => button(1, "Dismiss").click());
  // The second row's answer comes back first; the first row must stay locked.
  await act(async () => route.release[1]!());
  expect(button(0, "Dismiss").disabled).toBe(true);
  await act(async () => button(0, "Dismiss").click());
  expect(route.sent).toEqual([{ id: report(1).id, decision: "file" }, { id: report(2).id, decision: "dismiss" }]);
  await act(async () => route.release[0]!());
  expect(button(0, "Dismiss").disabled).toBe(true);
  expect(route.sent).toHaveLength(2);
  act(() => root.unmount());
});

test("two quick clicks on one report send one decision", async () => {
  const route = slowRoute();
  const { root, button } = await mount();
  await act(async () => { button(0, "File as an issue").click(); button(0, "Dismiss").click(); });
  expect(route.sent).toEqual([{ id: report(1).id, decision: "file" }]);
  await act(async () => route.release[0]!());
  act(() => root.unmount());
});

test("a failed decision unlocks only its own report so it can be tried again", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "The reports store did not answer." }, { status: 503 })));
  const { container, root, button } = await mount();
  await act(async () => button(0, "File as an issue").click());
  expect(button(0, "File as an issue").disabled).toBe(false);
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("The reports store did not answer.");
  act(() => root.unmount());
});
