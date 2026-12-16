import { open } from "node:fs/promises";
import { join } from "node:path";

const MAX_TAIL_BYTES = 64 * 1024;
const MAX_AGE_MS = 25_000;
const MARKER = "EVL-FEED/1 ";
const LINE = /(?:^|\[Lua\]\s+)EVL-FEED\/1 ([0-9a-f]{8}) (\d{1,10}) (-|\d{1,16})\r?$/;
export interface LiveGold { key: string; copper: number; capturedAt: string }

/** Read only the newest complete Everloot marker, even if it switches character or closes the feed. */
export async function readLiveGold(gameFolder: string, now = Date.now()): Promise<LiveGold | null> {
  try {
    const file = await open(join(gameFolder, "Logs", "General.log"), "r");
    try {
      const stat = await file.stat();
      if (!stat.isFile() || !stat.size) return null;
      const buffer = Buffer.alloc(Math.min(stat.size, MAX_TAIL_BYTES));
      const offset = stat.size - buffer.length;
      const { bytesRead } = await file.read(buffer, 0, buffer.length, offset);
      if (bytesRead !== buffer.length) return null;
      const lines = buffer.toString("utf8").split("\n");
      if (lines.pop()?.includes(MARKER)) return null;
      if (offset > 0) lines.shift();
      for (let index = lines.length - 1; index >= 0; index--) {
        const line = lines[index];
        if (!line.startsWith(MARKER) && !line.includes(`[Lua] ${MARKER}`)) continue;
        const match = LINE.exec(line);
        if (!match || match[3] === "-") return null;
        const at = Number(match[2]) * 1000, copper = Number(match[3]);
        if (at <= 0 || now < at || now - at > MAX_AGE_MS || !Number.isSafeInteger(copper)) return null;
        return { key: match[1], copper, capturedAt: new Date(at).toISOString() };
      }
      return null;
    } finally { await file.close(); }
  } catch { return null; }
}
