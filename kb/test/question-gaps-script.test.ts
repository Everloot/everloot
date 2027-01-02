import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

// The gap report must be exactly the script's output: the headline and the reproduction
// command come from the baseline it reads, not from text fixed at an earlier run.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(root, "kb/scripts/question-gaps.mjs");
const tmp = mkdtempSync(join(tmpdir(), "question-gaps-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function run(baseline: string, date: string): string {
  const out = join(tmp, `gaps-${date}.md`);
  execFileSync(process.execPath, [script, "--baseline", baseline, "--out", out, "--date", date], {
    cwd: root,
    stdio: "pipe",
  });
  return readFileSync(out, "utf8");
}

const flat = (text: string) => text.replace(/\s+/g, " ");

describe("question-gaps report", () => {
  it("prints the refreshed baseline's numbers and path", () => {
    const md = run("docs/evals/question-eval-2026-12-17-answerability.json", "2026-12-17");
    expect(md.startsWith("# Question gaps, 2026-12-17\n")).toBe(true);
    expect(flat(md)).toContain("The files-only bank answers 2,143 of 2,792 questions (76.76%).");
    expect(flat(md)).toContain("The bilingual bank answers 4,482 of 7,460 (60.08%).");
    expect(flat(md)).toContain("The bilingual 60.08% in the headline is a bank property");
    expect(md).toContain("--baseline docs/evals/question-eval-2026-12-17-answerability.json \\\n");
    expect(md).not.toContain("57.67%");
    expect(md).not.toContain("2026-12-15");
  });

  it("prints the older baseline's numbers and path", () => {
    const md = run("docs/evals/question-eval-2026-12-15-answerability.json", "2026-12-16");
    expect(md.startsWith("# Question gaps, 2026-12-16\n")).toBe(true);
    expect(flat(md)).toContain("The files-only bank answers 2,053 of 2,792 questions (73.53%).");
    expect(flat(md)).toContain("The bilingual bank answers 4,302 of 7,460 (57.67%).");
    expect(md).toContain("--baseline docs/evals/question-eval-2026-12-15-answerability.json \\\n");
  });

  it("gives the same bytes on a second run", () => {
    const a = run("docs/evals/question-eval-2026-12-17-answerability.json", "2026-12-17");
    const b = run("docs/evals/question-eval-2026-12-17-answerability.json", "2026-12-17");
    expect(b).toBe(a);
  });

  it("matches the committed report", () => {
    const md = run("docs/evals/question-eval-2026-12-17-answerability.json", "2026-12-17");
    const committed = readFileSync(join(root, "docs/evals/question-gaps-2026-12-17.md"), "utf8");
    // The committed report names its own path in the reproduction command.
    expect(md.replace("--out gaps-2026-12-17.md", "--out docs/evals/question-gaps-2026-12-17.md")).toBe(
      committed.replaceAll("\r\n", "\n"),
    );
  });
});
