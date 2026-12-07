import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import nextConfig from "../../../next.config.js";
import { latestAddonRelease, RELEASE_SUMMARY } from "@/lib/addon-release";
import { servedFile } from "@/lib/everloot-releases";

const release = vi.hoisted(() => ({ liveVerified: undefined as boolean | undefined }));
vi.mock("@/lib/addon-release", async () => {
  const actual = await vi.importActual<typeof import("@/lib/addon-release")>("@/lib/addon-release");
  return {
    ...actual,
    get ADDON_LIVE_VERIFIED() { return release.liveVerified ?? actual.ADDON_LIVE_VERIFIED; },
  };
});

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import AddonPage from "./page";

const DL = "https://github.com/Everloot/everloot/releases/download";
const addon = latestAddonRelease()!;
const served = servedFile(addon.downloadPath)!;
const addonZip = { name: `Everloot-${addon.version}.zip`, size: served.size, digest: `sha256:${served.sha256}`, browser_download_url: `${DL}/addon-v${addon.version}/Everloot-${addon.version}.zip` };
const desktop = (name: string, size: number) => ({ name, size, digest: `sha256:${"b".repeat(64)}`, browser_download_url: `${DL}/desktop-v0.1.0/${name}` });
const releases = [
  {
    tag_name: "desktop-v0.1.0", html_url: "https://github.com/Everloot/everloot/releases/tag/desktop-v0.1.0", published_at: "2026-10-19T15:22:44Z", draft: false, prerelease: false,
    assets: [
      desktop("Everloot-DesktopApp-0.1.0-linux-x86_64.AppImage", 127995716),
      desktop("Everloot-DesktopApp-0.1.0-mac-arm64.dmg", 130617780),
      desktop("Everloot-DesktopApp-0.1.0-win-x64-portable.exe", 113085564),
      desktop("Everloot-DesktopApp-0.1.0-win-x64-setup.exe", 113304866),
      desktop("SHA256SUMS", 443),
    ],
  },
  {
    tag_name: `addon-v${addon.version}`, html_url: `https://github.com/Everloot/everloot/releases/tag/addon-v${addon.version}`, published_at: "2026-10-18T00:05:47Z", draft: false, prerelease: false,
    assets: [addonZip, { name: "SHA256SUMS", size: 85, digest: null, browser_download_url: `${DL}/addon-v${addon.version}/SHA256SUMS` }],
  },
];

const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
async function render(answer: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(answer));
  return renderToStaticMarkup(await AddonPage());
}

afterEach(() => { release.liveVerified = undefined; vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("the page describes the in-game window, feature chooser and local-only stores", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  const text = visible(html);
  for (const term of ["What you get in game", "Home:", "Gold:", "Collection:", "Professions:", "Settings:", "/everloot window", "/everloot setup", "Collect data only", "Collect all", "gold ledger", "character roster", "never uploaded"]) {
    expect(text).toContain(term);
  }
  expect(html).toContain('href="/docs/guides/addon#window"');
  expect(text).toContain("boss kills sync with a linked character and are public");
  expect(text).toContain("Player tooltips require Desktop App 0.1.24 or later to show shared dungeon progress once it is available for your realm.");
});

test("the addon choices lead with the app, then website, then zip; desktop starts neutral", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  const choices = [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)]
    .map((match) => ({ href: match[1], text: match[2]!.trim() }));
  const start = choices.findIndex((choice) => choice.text === "Install with the CurseForge app");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(choices.slice(start, start + 3)).toEqual([
    { href: "https://www.curseforge.com/wow/addons/everloot", text: "Install with the CurseForge app" },
    { href: "https://www.curseforge.com/wow/addons/everloot", text: "CurseForge website" },
    { href: addon.downloadPath, text: "Download the zip" },
  ]);
  expect(html).toContain('href="#desktop-files"');
  expect(choices).toContainEqual({ href: "https://www.curseforge.com/wow/addons/everloot/gallery", text: "In-game screenshots on CurseForge" });
  expect(visible(html)).toContain("Choose your download");
});

test.each([
  { liveVerified: false, showsPendingNote: true },
  { liveVerified: true, showsPendingNote: false },
])("the regular release shows the pending note only before verification (verified: $liveVerified)",
  async ({ liveVerified, showsPendingNote }) => {
    release.liveVerified = liveVerified;
    const text = visible(await render(() => Promise.resolve(Response.json(releases))));
    expect(text).not.toContain("Alpha");
    expect(text.includes("Live-client verification is pending")).toBe(showsPendingNote);
  },
);

test("the release paragraph is shown only beside the zip it describes", async () => {
  const text = visible(await render(() => Promise.resolve(Response.json(releases))));
  expect(text).not.toContain("The Disenchanting tab is removed");
  expect(text.includes(RELEASE_SUMMARY.text)).toBe(RELEASE_SUMMARY.version === addon.version);
});

test.each([
  { reason: "different bytes", zip: { ...addonZip, digest: `sha256:${"0".repeat(64)}` } },
  { reason: "different size", zip: { ...addonZip, size: served.size + 1 } },
  { reason: "different filename", zip: { ...addonZip, name: "another-addon.zip" } },
  { reason: "unknown digest", zip: { ...addonZip, digest: null } },
])("the site keeps its own checksum but hides release sums for $reason", async ({ zip }) => {
  const mismatched = releases.map((release) => release.tag_name === `addon-v${addon.version}`
    ? { ...release, assets: [zip, release.assets[1]] }
    : release);
  const html = await render(() => Promise.resolve(Response.json(mismatched)));
  expect(html).toContain(`href="${addon.downloadPath}"`);
  expect(html).toContain(served.sha256);
  expect(html).not.toContain(`href="${DL}/addon-v${addon.version}/SHA256SUMS"`);
  expect(html).toContain(`href="${DL}/desktop-v0.1.0/SHA256SUMS"`);
});

test("the addon and every desktop build are offered with version, date, size and checksum", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  const text = visible(html);
  expect(html).toContain(`href="${addon.downloadPath}"`);
  // The same tested zip is on CurseForge, for players who install with its app.
  expect(html).toContain('href="https://www.curseforge.com/wow/addons/everloot"');
  expect(text).toContain("CurseForge website");
  expect(text).toContain("Opens the CurseForge page. Press Install there to add it in the app.");
  expect(text).toContain(`Version ${addon.version}, released 2026-10-18`);
  expect(text).toContain("Version 0.1.0, released 2026-10-19");
  for (const [label, size] of [["Windows installer", "108 MB"], ["Windows portable", "108 MB"], ["macOS disk image", "125 MB"], ["Linux AppImage", "122 MB"]]) {
    expect(text).toContain(`${label} (${size})`);
  }
  // Installer first, AppImage last, whatever order GitHub lists them in.
  expect(html.indexOf("win-x64-setup.exe")).toBeLessThan(html.indexOf("linux-x86_64.AppImage"));
  expect(html).toContain(`href="${DL}/desktop-v0.1.0/SHA256SUMS"`);
  expect(html).toContain(`href="${DL}/addon-v${addon.version}/SHA256SUMS"`);
  expect(html).toContain("b".repeat(64));
  // The addon's checksum is worked out from the zip the site serves.
  expect(html).toMatch(/<code[^>]*>[0-9a-f]{64}<\/code>/);
});

test("the page says the builds are unsigned and what Windows and macOS show", async () => {
  const text = visible(await render(() => Promise.resolve(Response.json(releases))));
  expect(text).toContain("not code-signed");
  expect(text).toContain("More info, then Run anyway");
  expect(text).toContain("Open Anyway");
  expect(text).not.toContain("opened by a person");
});

test("install steps, the upload page, privacy, data policy and source are linked", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  expect(visible(html)).toContain("Interface/AddOns");
  for (const href of ["/upload", "/privacy", "https://github.com/Everloot/everloot/blob/main/docs/DATA_POLICY.md", "https://github.com/Everloot/everloot/tree/main/addon", "https://github.com/Everloot/everloot/tree/main/desktop"]) {
    expect(html).toContain(`href="${href}"`);
  }
});

test("first setup checks use the game's version and window, the site's saved count and Desktop confirmation", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  const text = visible(html);
  expect(text).toContain("Run /everloot version in chat");
  expect(text).toContain("Open your dashboard with /everloot window");
  expect(text).toContain("records saved");
  expect(text).toContain("Choose the _forever_ game folder that contains WTF");
  expect(text).toContain("Review your sharing choices and press Start");
  expect(text).toContain("Watching");
  expect(text).toContain("Confirmed count");
  expect(html).toContain('href="/upload"');
});

test("with the showcase on, the privacy section links the sample character page; off, the page never points at a 404", async () => {
  vi.stubEnv("EVERLOOT_SHOWCASE", "1");
  const on = await render(() => Promise.resolve(Response.json(releases)));
  expect(on).toContain('href="/showcase/character"');
  expect(visible(on)).toContain("What your own character page looks like: see the sample character");
  vi.stubEnv("EVERLOOT_SHOWCASE", "");
  const off = await render(() => Promise.resolve(Response.json(releases)));
  expect(off).not.toContain("/showcase/character");
});

test("at build, when GitHub cannot be read the addon still downloads and the app points at the releases page", async () => {
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  const html = await render(() => Promise.reject(new Error("offline")));
  expect(html).toContain(`href="${addon.downloadPath}"`);
  expect(visible(html)).toContain("could not be loaded right now");
  expect(html).toContain('href="https://github.com/Everloot/everloot/releases"');
  expect(html).not.toContain("DesktopApp-");
});

test("at build, a failed read is asked again with a minute's lifetime, so a fallback page is rebuilt a minute after the deploy", async () => {
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  const answers = [() => Promise.reject(new Error("timed out")), () => Promise.resolve(Response.json(releases))];
  const fetch = vi.fn(() => answers.shift()!());
  vi.stubGlobal("fetch", fetch);
  const html = renderToStaticMarkup(await AddonPage());
  // The lowest lifetime among a page's fetches is the page's own (Next.js), so this sets the build's copy to a minute.
  const lifetimes = fetch.mock.calls.map((call) => ((call as unknown[])[1] as { next?: { revalidate?: number } }).next?.revalidate);
  expect(lifetimes).toEqual([3600, 60]);
  expect(html).toContain("DesktopApp-0.1.0-win-x64-setup.exe");
  expect(visible(html)).not.toContain("could not be loaded right now");
});

test("an hourly rebuild with GitHub down throws, so the cache keeps serving the last good page", async () => {
  await expect(render(() => Promise.resolve(new Response("limited", { status: 403 })))).rejects.toThrow("keep the last good page");
});

test("rebuilt without the repository's files, as on the Worker, the page offers the zip with the size and checksum from the build", async () => {
  const empty = mkdtempSync(join(tmpdir(), "worker-"));
  try {
    vi.spyOn(process, "cwd").mockReturnValue(empty);
    // Without the build's list there is nothing to read: what the Worker rendered before.
    expect(latestAddonRelease()).toBeNull();
    vi.stubEnv("EVERLOOT_DOWNLOADS", nextConfig.env!.EVERLOOT_DOWNLOADS);
    const html = await render(() => Promise.resolve(Response.json(releases)));
    expect(html).toContain(`href="${addon.downloadPath}"`);
    expect(visible(html)).toContain(`Addon ${addon.version} (.zip, `);
    expect(html).toContain(served.sha256);
    expect(html).toContain(`href="${DL}/addon-v${addon.version}/SHA256SUMS"`);
    expect(visible(html)).not.toContain("not available on this site");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("the old gold per hour address lands on a section that says where the calculator went", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  expect(html).toContain('id="gold-per-hour"');
  expect(visible(html)).toContain("Gold per hour, now in the addon");
  expect(html).toContain('href="/tools/auctions"');
});

/** The JSON-LD blocks in the page. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const blocks = (html: string): Record<string, any>[] => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));

test("the addon and the Desktop App each carry a SoftwareApplication with the version, download and systems the page shows", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  const apps = blocks(html).filter((b) => b["@type"] === "SoftwareApplication");
  expect(apps.map((a) => a.name)).toEqual(["Everloot addon", "Everloot Desktop App"]);
  const [addonApp, desktopApp] = apps;
  expect(addonApp).toMatchObject({ softwareVersion: addon.version, downloadUrl: `https://everloot.app${addon.downloadPath}`, url: "https://everloot.app/addon", sameAs: "https://www.curseforge.com/wow/addons/everloot", offers: { price: "0" } });
  expect(addonApp).not.toHaveProperty("operatingSystem");
  expect(desktopApp).toMatchObject({ softwareVersion: "0.1.0", downloadUrl: "https://github.com/Everloot/everloot/releases/tag/desktop-v0.1.0", operatingSystem: "Windows, macOS, Linux" });
  expect(desktopApp).not.toHaveProperty("sameAs");
  for (const app of apps) {
    expect(visible(html)).toContain(app.description);
    expect(JSON.stringify(app)).not.toMatch(/aggregateRating|ratingValue/);
  }
  // Without the release list, only the addon the site serves is described.
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  const offline = await render(() => Promise.reject(new Error("offline")));
  expect(blocks(offline).filter((b) => b["@type"] === "SoftwareApplication").map((a) => a.name)).toEqual(["Everloot addon"]);
});

test("the page says why to run the addon: what it records, what the site gives back and what it never collects", async () => {
  const html = await render(() => Promise.resolve(Response.json(releases)));
  const text = visible(html);
  for (const heading of ["Why run the addon", "What it records", "What the site gives back", "What it never collects or publishes"]) {
    expect(text).toContain(heading);
  }
  for (const href of ["/database", "/map", "/database/zones", "/docs/api", "/docs/mcp", "/methodology", "#privacy"]) {
    expect(html).toContain(`href="${href}"`);
  }
  // The census is described the way the data policy does: never a name, and on in a new install.
  expect(text).toContain("never a name");
  expect(text).toContain("on in a new install");
  // It counts players near you, nameplates included; the players module, which reads names, never reads them.
  expect(text).toContain("of players near you, including the ones the game shows a nameplate for");
  expect(text).toContain("players the game shows a nameplate for, so your own nameplate settings decide which of those it sees");
  expect(text).toMatch(/name, realm, race, class, level and guild of your own characters and of players you target, mouse over or group with,/);
  expect(text).toContain("Your install id, and the address an upload came from, are never published");
  expect(text).toContain("never plays your character");
});

test("the page promises no fact before three installs agree and does not present a drop rate as certain", async () => {
  const text = visible(await render(() => Promise.resolve(Response.json(releases))));
  expect(text).toContain("A fact is shown when three installs agree on it");
  expect(text).toContain("the page says nothing is confirmed");
  expect(text).toContain("It is not a promise that the item will drop for you");
  expect(text).not.toMatch(/guarantee|always drops|100%/i);
});

test("the page names no internal path and no AI", async () => {
  const text = visible(await render(() => Promise.resolve(Response.json(releases))));
  expect(text).not.toMatch(/R21|Users[\/]|\.t3|\bAI\b|Claude|ChatGPT|GPT|Codex/);
});

test("manual install steps name the Forever AddOns folder on Windows and macOS", async () => {
  const text = visible(await render(() => Promise.resolve(Response.json(releases))));
  expect(text).toContain(String.raw`World of Warcraft\_forever_\Interface\AddOns`);
  expect(text).toContain("/Applications/World of Warcraft/_forever_/Interface/AddOns");
});

test("the download page explains how the addon and Desktop App stay current", async () => {
  const text = visible(await render(() => Promise.resolve(Response.json(releases))));
  expect(text).toContain("The CurseForge app keeps the addon current. The Desktop App updates itself and the addon.");
});
