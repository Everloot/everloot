// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import UploadClient from "./UploadClient";

vi.mock("@/lib/analytics/track", () => ({ track: vi.fn() }));

let container: HTMLDivElement;
let root: Root;
let send: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  send = vi.fn();
  vi.stubGlobal("fetch", send);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<UploadClient />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function load(count: number) {
  // One install per row makes small, separate batches without a large fixture.
  const text = JSON.stringify({ addonVersion: "0.3.12", records: Array.from({ length: count }, (_, i) => ({
    kind: "loot", installId: `upload-ui-${i}`, eventId: `epoch:${i}`, capturedAt: "2026-10-28T00:00:00Z", sourceNpcId: 1, items: [],
  })) });
  const file = new File([text], "Everloot.json");
  Object.defineProperty(file, "text", { value: async () => text });
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}

async function click(label: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === label)!;
  expect(button).toBeDefined();
  await act(async () => button.click());
}

const rejected = () => Response.json({ ok: false, accepted: [], rejected: [{ index: 0, reason: "Try again later" }] }, { status: 422 });
const accepted = () => Response.json({ ok: true, persisted: true, uploadId: "saved", accepted: [{ index: 0, kind: "loot" }], rejected: [] });

test("the upload steps follow file selection, review and receipt", async () => {
  const current = () => container.querySelector('[aria-current="step"]')?.textContent;
  expect(current()).toContain("Choose file");
  expect(container.querySelector("fieldset")).toBeNull();
  await load(1);
  expect(current()).toContain("Review");
  expect(container.textContent).toContain("Everloot.json");
  expect(container.querySelector("fieldset input[type=checkbox]:checked")).toBeNull();
  send.mockResolvedValueOnce(accepted());
  await click("Send upload");
  expect(current()).toContain("Receipt");
});

test("contribution attribution is a separate unchecked choice after a durable upload", async () => {
  const text = JSON.stringify({ addonVersion: "0.3.12", records: [
    { kind: "loot", installId: "my-install", eventId: "epoch:1", capturedAt: "2026-11-12T00:00:00Z", sourceNpcId: 1, items: [] },
    { kind: "profession_owned", installId: "my-install", characterKey: "1234abcd" },
    { kind: "profession_owned", installId: "my-install", characterKey: "5678abcd" },
  ] });
  const file = new File([text], "Everloot.json");
  Object.defineProperty(file, "text", { value: async () => text });
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  send.mockResolvedValueOnce(accepted());
  await click("Send upload");
  expect(send).toHaveBeenCalledTimes(1);
  send.mockResolvedValueOnce(Response.json({ userId: "my-account", links: [{ id: "my-link", name: "Mychar", realm: "Realm" }] }));
  await click("Manage contribution identity");
  const consent = container.querySelector<HTMLInputElement>('input[aria-label="Share contribution character"]')!;
  expect(consent.checked).toBe(false);
  const save = [...container.querySelectorAll("button")].find(b => b.textContent === "Attribute these upload receipts")!;
  expect(save.disabled).toBe(true);
  await act(async () => consent.click());
  send.mockResolvedValueOnce(Response.json({ ok: true }));
  await click("Attribute these upload receipts");
  const [url, init] = send.mock.calls[2];
  expect(url).toBe("/api/me/contributions");
  expect(JSON.parse(init.body)).toMatchObject({ expectedUserId: "my-account", consent: true, linkId: "my-link", uploadIds: ["saved"], installId: "my-install", completionKeys: ["1234abcd", "5678abcd"] });
  expect(container.textContent).toContain("Request attribution saved");
  expect(container.textContent).toContain("does not mean this character authored every record");
});

test("the sample fills the preview but cannot be sent, and says so", async () => {
  await click("Load sample");
  expect(container.textContent).toContain("Review selected records");
  // QA round 15: each kind by its name, not its record key, and one batch is "1 batch".
  const preview = [...container.querySelectorAll("li")].map((li) => li.textContent);
  expect(preview).toEqual(expect.arrayContaining([expect.stringMatching(/^NPC sightings\d/), expect.stringMatching(/^Loot\d/)]));
  expect(container.textContent).not.toContain("npc_sighting");
  expect(container.textContent).toContain("1 batch.");
  expect(container.textContent).not.toContain("1 batches");
  expect(container.textContent).toContain("This is a sample, to show what an upload holds. It is never sent. Choose your own file to upload.");
  const sendButton = [...container.querySelectorAll("button")].find((b) => b.textContent === "Samples are not sent")!;
  expect(sendButton.disabled).toBe(true);
  await act(async () => sendButton.click());
  expect(send).not.toHaveBeenCalled();
  // A real file afterwards can be sent as before.
  await load(1);
  expect(container.textContent).not.toContain("This is a sample");
  send.mockResolvedValueOnce(accepted());
  await click("Send upload");
  expect(send).toHaveBeenCalledTimes(1);
});

test("a file without its own character key stays anonymous and explains the limit", async () => {
  await load(1); send.mockResolvedValueOnce(accepted()); await click("Send upload");
  expect(container.textContent).toContain("This file has no matching character key for attribution");
  expect(container.textContent).not.toContain("Observed character names establish");
  expect(send).toHaveBeenCalledTimes(1);
});

test("a saved observation points to coverage without treating a storage receipt as confirmation", async () => {
  await load(1);
  expect(container.querySelector('a[href="/database/coverage"]')).toBeNull();
  send.mockResolvedValueOnce(accepted());
  await click("Send upload");
  const receipt = container.querySelector('[role="status"]');
  expect(receipt?.textContent).toContain("Public facts are checked separately");
  expect(receipt?.querySelector('a[href="/database/coverage"]')?.textContent).toBe("See where another report can help");
});

test("a rejected batch and saved batch remain visible while retry sends only the failed later batch", async () => {
  await load(3);
  send.mockResolvedValueOnce(rejected()).mockResolvedValueOnce(accepted())
    .mockResolvedValueOnce(Response.json({ error: "Storage unavailable" }, { status: 503 }));
  await click("Send upload");
  expect(send).toHaveBeenCalledTimes(3);
  expect(container.textContent).toContain("2 of 3 batches processed; 1 records saved, 1 records rejected");
  expect(container.textContent).toContain("Rejected records were not saved. Keep your original file");
  expect(container.textContent).toContain("Upload paused");
  send.mockResolvedValueOnce(accepted());
  await click("Resume upload");
  expect(send.mock.calls.map((call) => JSON.parse(call[1].body).records[0].eventId)).toEqual(["epoch:0", "epoch:1", "epoch:2", "epoch:2"]);
  expect(container.textContent).toContain("3 of 3 batches processed; 2 records saved, 1 records rejected");
  expect(container.querySelector("progress")?.getAttribute("aria-label")).toBe("Processed upload batches");
});

test("an upload with nothing accepted reports rejection and zero saved records", async () => {
  await load(1);
  send.mockResolvedValueOnce(rejected());
  await click("Send upload");
  expect(container.textContent).toContain("Upload processed with rejections");
  expect(container.textContent).toContain("1 of 1 batches processed; 0 records saved, 1 records rejected");
  expect(container.textContent).toContain("Try again later");
  expect(container.textContent).toContain("Rejected records were not saved. Keep your original file");
  expect(container.textContent).not.toContain("batches confirmed");
  expect(container.querySelector('a[href="/database/coverage"]')).toBeNull();
});

test("the preview counts boss pulls, says what they hold and how to stop them, only where the site keeps them", async () => {
  const pull = { kind: "pull_summary", installId: "upload-ui-pull", eventId: "epoch:1", capturedAt: "2026-11-02T12:00:00Z", encounterId: 1144,
    name: "Rhahk'zor", instanceMapId: 36, success: true, realm: "Forever", members: [{ name: "Thrallina", class: "SHAMAN" }] };
  const text = JSON.stringify({ addonVersion: "0.3.16", records: [pull] });
  const choose = async () => {
    const file = new File([text], "Everloot.json");
    Object.defineProperty(file, "text", { value: async () => text });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  };
  // Switch off: the row is read as the site then reads it, an unknown kind, as before boss pulls.
  await choose();
  expect(container.textContent).not.toContain("Boss pulls");
  expect(container.textContent).toContain("and 1 invalid records stay out of this upload");
  await act(async () => root.render(<UploadClient pullSummaries />));
  await choose();
  expect(container.textContent).toContain("Boss pulls in this upload: 1.");
  expect(container.textContent).toContain("/everloot pulls off");
  expect(container.textContent).toContain("name, realm, class, role and the damage, healing, damage taken and deaths");
  expect(container.textContent).toContain("Everloot keeps them privately for a year");
  expect(container.querySelector('a[href="/players/opt-out"]')?.textContent).toBe("hide a character");
});

const reportAt = "2026-12-19T12:00:00Z";
const lootRow = { kind: "loot", installId: "upload-ui-report", eventId: "epoch:1", capturedAt: reportAt, sourceNpcId: 1, items: [] };
const reportRow = { kind: "bug_report", installId: "upload-ui-report", eventId: "report:1", capturedAt: reportAt, reportId: "0123456789abcdef", area: "addon",
  tool: "everloot-window", what: "The window closed by itself after a scan." };
async function loadRows(records: unknown[]) {
  const text = JSON.stringify({ addonVersion: "0.3.17", records });
  const file = new File([text], "Everloot.json");
  Object.defineProperty(file, "text", { value: async () => text });
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}
const kindsSent = (call: number) => JSON.parse(String(send.mock.calls[call]![1]!.body)).records.map((r: { kind: string }) => r.kind);

test("an in-game report waits for a receipt that says the site reads them, goes once, and is remembered", async () => {
  localStorage.clear();
  await loadRows([lootRow, reportRow]);
  expect(container.textContent).toContain("Problem reports you wrote in the game: 1. They go after the rest of this upload, privately to the Everloot team for review, and are never shown on this site.");
  expect(container.textContent).toContain("A report the team files becomes a public issue on Everloot's GitHub");
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "b", bugReports: true, accepted: [{ index: 0, kind: "bug_report" }], rejected: [] }));
  await click("Send upload");
  expect(kindsSent(0)).toEqual(["loot"]);
  expect(kindsSent(1)).toEqual(["bug_report"]);
  expect(container.textContent).toContain("1 problem report sent privately to the Everloot team.");
  // A second pick of the same file (or a reload) does not send it again.
  await loadRows([lootRow, reportRow]);
  expect(container.textContent).not.toContain("Problem reports you wrote in the game");
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "c", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  expect(send).toHaveBeenCalledTimes(3);
  expect(kindsSent(2)).toEqual(["loot"]);
});

test("an in-game report is not sent to a site whose receipt does not say it reads them", async () => {
  localStorage.clear();
  await loadRows([lootRow, reportRow]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  expect(send).toHaveBeenCalledTimes(1);
  expect(kindsSent(0)).toEqual(["loot"]);
  expect(container.textContent).toContain("This browser sends problem reports only after an upload's receipt shows the site takes them. To send one now, use Copy details in the game's report window and paste it at everloot.app/report. They stay in your file, are not marked sent, and go with a later upload.");
});

test("a refused in-game report is not remembered and goes again with a later upload", async () => {
  localStorage.clear();
  await loadRows([lootRow, reportRow]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  send.mockResolvedValueOnce(Response.json({ ok: false, bugReports: true, accepted: [], rejected: [{ index: 0, reason: "daily report limit reached" }] }, { status: 422 }));
  await click("Send upload");
  expect(kindsSent(1)).toEqual(["bug_report"]);
  expect(container.textContent).toContain("0 problem reports sent privately to the Everloot team. 1 could not be taken now; it stays in your file and goes with a later upload.");
  await loadRows([lootRow, reportRow]);
  expect(container.textContent).toContain("Problem reports you wrote in the game: 1.");
});

test("a file with only an in-game report says it waits for an upload with other records", async () => {
  localStorage.clear();
  await loadRows([reportRow]);
  expect(container.textContent).toContain("This file has nothing else to send, so they wait for a later upload with other records.");
  expect(container.textContent).toContain("To send one now, use Copy details in the game's report window and paste it at everloot.app/report.");
  expect(sendButton("Send problem reports").disabled).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

const sendButton = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!;

test("after an earlier receipt confirmed the site takes reports, a file with only reports sends them on their own", async () => {
  localStorage.clear();
  await loadRows([lootRow]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  await loadRows([reportRow]);
  expect(container.textContent).toContain("This file has nothing else to send, so they go on their own.");
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "b", bugReports: true, accepted: [{ index: 0, kind: "bug_report" }], rejected: [] }));
  await click("Send problem reports");
  expect(send).toHaveBeenCalledTimes(2);
  expect(kindsSent(1)).toEqual(["bug_report"]);
  expect(container.textContent).toContain("1 problem report sent privately to the Everloot team.");
  expect(sendButton("Send problem reports").disabled).toBe(true);
});

test("a later receipt that says the site no longer takes reports holds them again", async () => {
  localStorage.clear();
  await loadRows([lootRow]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  await loadRows([lootRow, reportRow]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "b", bugReports: false, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  expect(send).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("They stay in your file, are not marked sent, and go with a later upload.");
  await loadRows([reportRow]);
  expect(container.textContent).toContain("so they wait for a later upload with other records.");
  expect(sendButton("Send problem reports").disabled).toBe(true);
});

test("a receipt without the flag, as from a site rolled back to before reports, undoes an earlier yes", async () => {
  localStorage.clear();
  await loadRows([lootRow]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  await loadRows([lootRow, reportRow]);
  // The shape the intake answered with before in-game reports: no bugReports at all.
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "b", accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  expect(send).toHaveBeenCalledTimes(2);
  expect(kindsSent(1)).toEqual(["loot"]);
  expect(container.textContent).toContain("They stay in your file, are not marked sent, and go with a later upload.");
  await loadRows([reportRow]);
  expect(sendButton("Send problem reports").disabled).toBe(true);
});

test("a report-only send the site refuses stays pending and can be retried", async () => {
  localStorage.clear();
  await loadRows([lootRow]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  await click("Send upload");
  await loadRows([reportRow]);
  send.mockResolvedValueOnce(Response.json({ ok: false, bugReports: true, accepted: [], rejected: [{ index: 0, reason: "daily report limit reached" }] }, { status: 422 }));
  await click("Send problem reports");
  expect(container.textContent).toContain("0 problem reports sent privately to the Everloot team. 1 could not be taken now");
  expect(sendButton("Send problem reports").disabled).toBe(false);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "c", bugReports: true, accepted: [{ index: 0, kind: "bug_report" }], rejected: [] }));
  await click("Send problem reports");
  expect(send).toHaveBeenCalledTimes(3);
  expect(kindsSent(2)).toEqual(["bug_report"]);
  expect(container.textContent).toContain("1 problem report sent privately to the Everloot team.");
});

test("a sent report is remembered by its install and event as a pair, so ids with colons never hide another report", async () => {
  localStorage.clear();
  const first = { ...reportRow, installId: "install-1:abc", eventId: "report:1" };
  const second = { ...reportRow, installId: "install-1", eventId: "abc:report:1" };
  await loadRows([lootRow, first]);
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "a", bugReports: true, accepted: [{ index: 0, kind: "loot" }], rejected: [] }));
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "b", bugReports: true, accepted: [{ index: 0, kind: "bug_report" }], rejected: [] }));
  await click("Send upload");
  expect(container.textContent).toContain("1 problem report sent privately to the Everloot team.");
  await loadRows([first, second]);
  expect(container.textContent).toContain("Problem reports you wrote in the game: 1.");
  send.mockResolvedValueOnce(Response.json({ ok: true, persisted: true, uploadId: "c", bugReports: true, accepted: [{ index: 0, kind: "bug_report" }], rejected: [] }));
  await click("Send problem reports");
  const sent = JSON.parse(String(send.mock.calls[2]![1]!.body)).records as { installId: string; eventId: string }[];
  expect(sent.map((row) => [row.installId, row.eventId])).toEqual([["install-1", "abc:report:1"]]);
});
