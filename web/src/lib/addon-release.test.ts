import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { RELEASE_SUMMARY } from "./addon-release";

const repo = join(__dirname, "..", "..", "..");

test("the /addon release summary is for the version in addon/Everloot.toc", () => {
  const toc = readFileSync(join(repo, "addon", "Everloot.toc"), "utf8");
  const version = /^## Version: (\d+\.\d+\.\d+)\s*$/m.exec(toc)?.[1];
  expect(version).toBeDefined();
  expect(RELEASE_SUMMARY.version, "Rewrite RELEASE_SUMMARY from the new CHANGELOG entry").toBe(version);
});

test("the CHANGELOG has an entry for the summarised release", () => {
  const changelog = readFileSync(join(repo, "CHANGELOG.md"), "utf8");
  expect(changelog).toContain(`## [${RELEASE_SUMMARY.version}] - `);
});
