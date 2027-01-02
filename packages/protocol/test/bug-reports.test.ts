import { describe, expect, test } from "vitest";
import { ALL_RECORD_KINDS, BUG_REPORT_KINDS, intakeReceipt, parseRecords, PUBLIC_RECORD_KINDS, sharingCategory, UPLOAD_LIMITS } from "../src/index.js";

const row = {
  installId: "test-install-1234", capturedAt: "2026-12-19T18:00:00.000Z", eventId: "bug_report:r-0001-abcd",
  kind: "bug_report", reportId: "r-0001-abcd", area: "addon", tool: "sniper",
  what: "The scan button stays grey after the auction house window opens.",
  steps: "Open the auction house, click Scan.", block: "Everloot 0.3.40\nerror: core.lua:361 attempt to index nil",
};

const reasons = (rows: unknown[]) => parseRecords(rows).receipt.rejected.map((r) => r.reason);

describe("bug_report records", () => {
  test("it is a record kind, private, and needs no sharing choice", () => {
    expect(BUG_REPORT_KINDS).toEqual(["bug_report"]);
    expect(ALL_RECORD_KINDS).toContain("bug_report");
    expect(PUBLIC_RECORD_KINDS).not.toContain("bug_report");
    const parsed = parseRecords([row]);
    expect(parsed.receipt.rejected).toEqual([]);
    expect(parsed.records).toEqual([row]);
    expect(sharingCategory(parsed.records[0]!)).toBeNull();
  });

  test("steps and the block are optional", () => {
    const { steps: _s, block: _b, ...bare } = row;
    expect(reasons([bare])).toEqual([]);
  });

  test("the required fields and the limits are checked", () => {
    for (const field of ["reportId", "area", "tool", "what"]) {
      const { [field]: _gone, ...without } = row as Record<string, unknown>;
      expect(reasons([without]), field).toHaveLength(1);
    }
    for (const reportId of ["short", "has space-123", "x".repeat(65), "r_0001_abcd"]) expect(reasons([{ ...row, reportId }]), reportId).toHaveLength(1);
    expect(reasons([{ ...row, area: "phone" }])).toHaveLength(1);
    for (const tool of ["", "Sniper", "a b", "x".repeat(81)]) expect(reasons([{ ...row, tool }]), tool).toHaveLength(1);
    expect(reasons([{ ...row, what: "too short" }])).toHaveLength(1);
    expect(reasons([{ ...row, what: "x".repeat(4001) }])).toHaveLength(1);
    expect(reasons([{ ...row, steps: "x".repeat(4001) }])).toHaveLength(1);
    expect(reasons([{ ...row, block: "x".repeat(8001) }])).toHaveLength(1);
  });

  test("an upload may carry 3 reports, and a receipt may say the site reads them", () => {
    expect(UPLOAD_LIMITS.reportsPerUpload).toBe(3);
    const receipt = { ok: true, persisted: true, uploadId: "6f1f1a4e-1d1c-4c47-9d0a-0d1b2c3d4e5f", accepted: [], rejected: [] };
    expect(intakeReceipt.parse({ ...receipt, bugReports: true }).bugReports).toBe(true);
    expect(intakeReceipt.parse(receipt).bugReports).toBeUndefined();
    expect(intakeReceipt.safeParse({ ...receipt, bugReports: false }).success).toBe(false);
  });
});
