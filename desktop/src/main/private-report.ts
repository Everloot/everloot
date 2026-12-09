import { randomUUID } from "node:crypto";
import { closeSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Replace the user-selected file only after the complete report has been written beside it. */
export function writePrivateReport(destination: string, text: string): void {
  const temporary = join(dirname(destination), `.everloot-${randomUUID()}.tmp`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    try { writeFileSync(fd, text, "utf8"); }
    finally { closeSync(fd); }
    renameSync(temporary, destination);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* Preserve the write or rename error. */ }
    throw error;
  }
}
