import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mergeCorpus, publicRecords } from "./corpus.js";

/** One upload file as stored: its records, and the intake route's reporter hash when it has one. */
export interface UploadPayload { records: unknown[]; reporter?: string }

/** Every upload JSON file in a directory, as stored. A bad file, or one without a record array, is skipped. */
export function loadUploadPayloads(dir: string): UploadPayload[] {
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((file) => file.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const payloads: UploadPayload[] = [];
  for (const file of files) {
    try {
      const payload = JSON.parse(readFileSync(join(dir, file), "utf8").replace(/^\uFEFF/, "")) as { records?: unknown; reporter?: unknown };
      if (!Array.isArray(payload.records)) continue;
      payloads.push({ records: payload.records, ...(typeof payload.reporter === "string" ? { reporter: payload.reporter } : {}) });
    } catch {
      continue;
    }
  }
  return payloads;
}

/** Every record array in a directory of upload JSON files, merged as the corpus keeps them. A bad file is skipped. */
export function loadUploadRecords(dir: string): unknown[] {
  return publicRecords(mergeCorpus(undefined, loadUploadPayloads(dir).flatMap((p) => p.records)));
}
