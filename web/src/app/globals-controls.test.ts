import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss, { type Rule } from "postcss";
import tailwind from "tailwindcss";
import { expect, test } from "vitest";
import config from "../../tailwind.config";

// `@apply rounded-full` copies every rule that names `.rounded-full`, so a round menu could be drawn square by the
// copy. This reads the built file, since the source alone looks right.
test("the built dropdown and search rules all leave a round one alone", async () => {
  const file = join(__dirname, "globals.css");
  const built = await postcss([tailwind({ ...config, content: [{ raw: '<select class="rounded-full border-accent">' }] })]).process(readFileSync(file, "utf8"), { from: file });
  const drawn: Rule[] = [];
  built.root.walkRules((rule) => {
    if (rule.selectors.some((s) => /(^|\s)select:|input\[type="search"\]/.test(s))) drawn.push(rule);
  });
  expect(drawn.length).toBeGreaterThan(4);
  const loose = drawn.filter((r) => !r.selectors.every((s) => s.includes('[class~="rounded-full"]')));
  expect(loose.map((r) => r.selector)).toEqual([]);
});
