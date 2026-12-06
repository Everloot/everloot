import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import ReportPage, { metadata } from "./page";
import ReportForm from "./ReportForm";

const page = async (params: Record<string, string> = {}) => renderToStaticMarkup(await ReportPage({ searchParams: Promise.resolve(params) }));

test("the page is a form without login: where, the tool group, what happened, steps, the addon block, an email and the privacy line", async () => {
  const html = await page();
  expect(html).toContain("<h1");
  expect(html).toContain("Report a problem");
  expect(html).toMatch(/<select name="area"[^>]*>[\s\S]*<option[^>]*value="addon"[^>]*>The addon, in game<\/option>[\s\S]*value="site"[\s\S]*value="desktop"[\s\S]*value="data"/);
  expect(html).toMatch(/<select name="tool"[^>]*>\s*<optgroup label="Addon \(in game\)">[\s\S]*Everloot window[\s\S]*Something else<\/option>/);
  expect(html).toContain('name="what"');
  expect(html).toContain('name="steps"');
  expect(html).toContain('name="statusBlock"');
  expect(html).toContain('name="email"');
  expect(html).toContain('type="email"');
  expect(html).toContain("become a public GitHub issue");
  expect(html).toContain("Your email and your address never do");
  // The honeypot is hidden from people and assistive technology.
  expect(html).toMatch(/<div class="hidden" aria-hidden="true">[\s\S]*name="website"/);
  expect(html).not.toContain("cf-turnstile");
  expect(metadata.robots).toEqual({ index: false, follow: true });
});

test("a site report from a page link prefills the area and the page, and only everloot.app addresses are kept", async () => {
  const html = await page({ area: "site", page: "/database/items/12345" });
  expect(html).toMatch(/<select name="area"[^>]*>[\s\S]*<option value="site" selected/);
  expect(html).toContain('value="https://everloot.app/database/items/12345"');
  expect(html).toMatch(/<optgroup label="everloot.app">/);
  expect(await page({ area: "site", page: "https://evil.example/x" })).not.toContain("evil.example");
  expect(await page({ area: "nowhere" })).toMatch(/<option value="addon" selected/);
});

test("a desktop report keeps the app version and the data area offers the wrong-data choice", async () => {
  expect(await page({ area: "desktop", page: "Everloot Desktop App 0.1.25" })).toContain('value="Everloot Desktop App 0.1.25"');
  expect(await page({ area: "data" })).toMatch(/<optgroup label="Data">[\s\S]*Wrong data on a page/);
});

test("the widget renders only with a site key, and a known tool is preselected", () => {
  const withKey = renderToStaticMarkup(<ReportForm turnstileSiteKey="1x000" />);
  expect(withKey).toContain('class="cf-turnstile"');
  expect(withKey).toContain('data-sitekey="1x000"');
  const chosen = renderToStaticMarkup(<ReportForm area="addon" tool="minimap-button" />);
  expect(chosen).toMatch(/<option value="minimap-button" selected/);
});
