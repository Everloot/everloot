import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

/** The guide reads its switches at render, so each case imports it fresh. */
async function render(): Promise<string> {
  const { default: Page } = await import("./page");
  return renderToStaticMarkup(Page());
}

test("the guide points at no sample character, with character pages on or off", async () => {
  for (const on of ["1", ""]) {
    vi.stubEnv("EVERLOOT_SHOWCASE", on);
    vi.resetModules();
    const html = await render();
    expect(html).toContain("Danger zone");
    expect(html).not.toContain("/showcase/");
    expect(html).not.toContain("sample character");
  }
});
