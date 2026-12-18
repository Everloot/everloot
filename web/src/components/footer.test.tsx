import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock("./CookieConsent", () => ({ CookiePreferencesButton: () => <button type="button">Cookie preferences</button> }));

import Footer from "./Footer";
import { NON_AFFILIATION, TRADEMARK_LINE } from "@/lib/jsonld";
import { LAUNCH_AT } from "@/data/wow-forever";

afterEach(() => { vi.unstubAllEnvs(); });

const html = () => renderToStaticMarkup(<Footer />);

test("links the four verified social profiles on desktop and mobile", () => {
  const markup = html();
  for (const href of ["https://x.com/WowEverloot", "https://www.facebook.com/WowEverloot", "https://www.instagram.com/woweverloot/", "https://www.pinterest.com/woweverloot/"]) {
    expect(markup.split(`href="${href}"`).length - 1, href).toBe(2);
  }
});
test("the group links are at least 24 pixels wide, so the one-letter X link is tappable", () => {
  const links = html().match(/<a [^>]*>X<\/a>/g) ?? [];
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) expect(link).toContain("min-w-6");
});
const text = () => html().replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

function sourceHref(): string | undefined {
  return html().match(/<a href="([^"]+)"[^>]*>Source<\/a>/)?.[1];
}

test("links Source to the deployed commit", () => {
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "abc1234");
  expect(sourceHref()).toBe("https://github.com/Everloot/everloot/tree/abc1234");
});

test("links Source to the repository when no commit is known", () => {
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "");
  expect(sourceHref()).toBe("https://github.com/Everloot/everloot");
});

test("ignores a malformed sha", () => {
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "../x");
  expect(sourceHref()).toBe("https://github.com/Everloot/everloot");
});

test("names the deployed build only when one is known", () => {
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "abc1234def5678");
  expect(text()).toContain("Build abc1234");
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "");
  expect(text()).not.toContain("Build ");
});

test("states the code and data licences", () => {
  expect(text()).toContain("R21 Media Group, LLC. ");
  expect(text()).toContain("Code AGPL-3.0.");
  expect(text()).toContain("Everloot data CC BY-SA 4.0");
});

test("one site-wide credit line, linked to the full credits on /methodology", () => {
  expect(text()).toContain("Game data and art © Blizzard Entertainment · Everloot data CC BY-SA 4.0 · Item, quest, NPC and spell names from the Warcraft Wiki (CC BY-SA 4.0) · Credits");
  expect(html()).toMatch(/<p data-site-credit[^>]*>[\s\S]*href="\/methodology#credits"[\s\S]*<\/p>/);
});

test("links the full trademark notice and credits instead of repeating them on every page", () => {
  expect(html()).toContain('href="/terms#trademarks"');
  expect(html()).toContain('href="/methodology#credits"');
  expect(text()).not.toContain(TRADEMARK_LINE);
  expect(text()).not.toContain(NON_AFFILIATION);
});

test("links the report form beside Contact, so a problem can be reported without an account", () => {
  expect(html()).toMatch(/<a href="\/contact"[^>]*>Contact<\/a><\/li><li><a href="\/report"[^>]*>Report a problem<\/a>/);
});

test("links How we count and the Discord invite", () => {
  expect(html()).toContain('href="/methodology"');
  expect(html()).toContain('href="https://discord.gg/9CKsbHTRu3"');
});

test("links every legal page and the privacy choices anchor", () => {
  const markup = html();
  for (const href of ["/privacy", "/terms", "/security", "/privacy#choices", "/terms#takedown", "/contact"]) {
    expect(markup, href).toContain(`href="${href}"`);
  }
  expect(markup).toContain("Cookie preferences");
});

test("groups the links under their names: one line each on a wide screen, a disclosure each on a phone", () => {
  const markup = html();
  expect(markup).toContain('aria-label="Footer"');
  for (const heading of ["Browse", "Data and API", "Project"]) {
    expect(markup).toMatch(new RegExp(`<h2[^>]*>${heading}</h2>`));
    expect(markup).toMatch(new RegExp(`<summary[^>]*>${heading}<svg`));
  }
  expect(markup.match(/<details/g)).toHaveLength(3);
  // Group names are labels, sans like every other label; mono is for numbers, ids and builds.
  expect(markup).not.toMatch(/<(?:h2|summary) class="[^"]*font-mono/);
  expect(markup).toContain('<h2 class="sr-only">Legal</h2>');
});

test("is compact: two rows, no four-column block", () => {
  const markup = html();
  expect(markup).not.toMatch(/grid-cols-\[2fr/);
  expect(markup).not.toContain("pt-12");
  // Row one: the wordmark, the tagline, the groups and the icons; row two: the legal links over the small print.
  expect(text()).toContain("The WoW: Forever database, written by its players.");
  expect(markup).toMatch(/aria-label="Discord"[\s\S]*aria-label="GitHub"/);
});

test("keeps every link the four-column footer had, less Upload, hidden until polished", () => {
  const markup = html();
  const before = [
    "/database", "/map", "/changes", "/news", "/lore", "/addons",
    "/addon", "/docs", "/methodology", "https://github.com/Everloot/everloot/blob/main/docs/DATA_POLICY.md", "/changes/feed.xml", "/news/feed.xml",
    "/about", "/contact", "https://discord.gg/9CKsbHTRu3", "https://github.com/Everloot/everloot",
    "https://github.com/Everloot/everloot/blob/main/CONTRIBUTING.md", "/security",
    "/privacy", "/terms", "/privacy#choices", "/terms#takedown", "/terms#trademarks", "/accessibility",
    "/methodology#credits", "mailto:hello@everloot.app", "/",
  ];
  for (const href of before) expect(markup, href).toContain(`href="${href}"`);
});

test("Browse links the guides, and the guides feed sits beside the other feeds; Upload is not linked", () => {
  const markup = html();
  expect(markup).toMatch(/<a href="\/classes"[^>]*>Classes<\/a><\/li><li><a href="\/guides"[^>]*>Guides<\/a>/);
  expect(markup).toMatch(/>Changes feed \(RSS\)<\/a><\/li><li><a href="\/guides\/feed.xml"[^>]*>Guides feed \(RSS\)<\/a>/);
  expect(markup).not.toContain('href="/upload"');
});

test("the footer offers the illustrated bug report control alongside the site preferences", () => {
  expect(html()).toMatch(/Cookie preferences[\s\S]*<button[^>]+aria-label="Report a bug"[^>]+aria-haspopup="dialog"[^>]*>\s*<svg[^>]+aria-hidden="true"/i);
});

test("Glint perches on the footer's edge as a labelled button, his drawing hidden from screen readers", () => {
  const markup = html();
  expect(markup).toMatch(/data-footer-glint[\s\S]*<button[^>]*aria-label="Glint, the Everloot mascot"[^>]*>\s*<svg[^>]*aria-hidden="true"/);
  expect(markup).toMatch(/data-footer-glint[\s\S]*aria-live="polite"/);
});

test("says when the beta ended and when the game launches, and from the launch instant that it launched", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(Date.parse(LAUNCH_AT) - 1));
    expect(text()).toContain("The beta ran until October 23, 2026, and the game launches November 4, 2026.");
    vi.setSystemTime(new Date(LAUNCH_AT));
    expect(text()).toContain("The beta ran until October 23, 2026, and the game launched on November 4, 2026.");
  } finally {
    vi.useRealTimers();
  }
});

test("on phones every footer link outside a sentence takes a 44 px tall touch area, and desktop keeps its sizes", () => {
  const markup = html();
  const classOf = (re: RegExp) => (markup.match(re) ?? []).map((m) => m.match(/class="([^"]*)"/)![1].split(" "));
  const groupLinks = classOf(/<a [^>]*>(?:About|Database|Get the addon)<\/a>/g);
  expect(groupLinks.length).toBe(6);
  for (const c of groupLinks) expect(c).toEqual(expect.arrayContaining(["min-h-11", "md:min-h-6"]));
  const legal = classOf(/<a [^>]*>(?:Privacy policy|Accessibility)<\/a>/g);
  expect(legal.length).toBe(2);
  for (const c of legal) expect(c).toEqual(expect.arrayContaining(["min-h-11", "md:min-h-6"]));
  for (const c of classOf(/<summary [^>]*>/g)) expect(c).toContain("min-h-11");
  for (const c of classOf(/<a [^>]*aria-label="(?:Discord|GitHub)"[^>]*>/g)) expect(c).toEqual(expect.arrayContaining(["h-11", "w-11", "md:h-8", "md:w-8"]));
  expect(classOf(/<a [^>]*href="\/"[^>]*>/g)[0]).toContain("tap-44");
  expect(markup).toMatch(/<li class="[^"]*\[&amp;&gt;button\]:min-h-11 [^"]*md:\[&amp;&gt;button\]:min-h-6/);
  // The build pill keeps its height: its links take the touch area as padding cancelled by an equal negative margin.
  for (const c of classOf(/<a [^>]*>(?:files read|newest seen) [^<]*<\/a>/g)) expect(c).toEqual(expect.arrayContaining(["py-3.5", "-my-3.5", "md:py-0", "md:my-0"]));
});

test("on phones the links inside the small print (Credits, the build, the contact address) are 44 px rows too; desktop keeps them inline", () => {
  vi.stubEnv("EVERLOOT_COMMIT_SHA", "abc1234def5678");
  const markup = html();
  const links = [/<a [^>]*>Credits<\/a>/, /<a [^>]*>abc1234<\/a>/, /<a href="mailto:[^"]*"[^>]*>/].map((re) => markup.match(re)?.[0] ?? "");
  for (const link of links) {
    const c = link.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
    expect(c, link).toEqual(expect.arrayContaining(["max-md:inline-flex", "max-md:min-h-11", "max-md:items-center"]));
    expect(c.some((name) => /^(?:md:|lg:)?(?:inline-flex|min-h-)/.test(name)), link).toBe(false);
  }
});

test("the credit line elsewhere (the map's sidebar) keeps its plain inline link", async () => {
  const { SiteCredit } = await import("./Footer");
  const link = renderToStaticMarkup(<SiteCredit />).match(/<a [^>]*>Credits<\/a>/)?.[0] ?? "";
  expect(link).toContain('class="text-fg-2 underline');
  expect(link).not.toContain("min-h-11");
});
