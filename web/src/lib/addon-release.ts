import { readdirSync } from "node:fs";
import { join } from "node:path";

export interface AddonRelease {
  version: string;
  /** Site path of the zip, served from web/public/downloads. */
  downloadPath: string;
}

/**
 * Whether the addon has been checked in the live Forever client. Only a person who ran it there can say so, so this
 * is flipped by hand, never by date; the home page and the addon page both read it.
 */
// Release 0.3.48 awaits an in-game check of its exact archive.
export const ADDON_LIVE_VERIFIED = false;

/**
 * The /addon page's one-paragraph summary of the release in addon/Everloot.toc, written by hand from its CHANGELOG
 * entry. The page shows it only beside the zip of the same version, and addon-release.test.ts fails when the TOC moves
 * on without it, so a summary of an older release never sits under a newer version.
 */
export const RELEASE_SUMMARY = {
  version: "0.3.48",
  text: "Everloot now prices the material bundles of the Waylaid Crates in your bags with /everloot crates, and /everloot shuffles shows what your learned recipes could turn a material into and where selling pays most. The Deals page adds a list of items a merchant buys for more than their buyout, and the Sell tab warns when your price is at least 40% below this house's normal price. A small farm helper, /everloot gph farm, runs your gold per hour session and lists the ore and herb spots you gathered at. Searches no longer save a wrong none listed result, and a scan whose auction house was not recorded no longer prices anything except a tooltip or item lookup that says so.",
};

const NAME = /^Everloot-(\d+)\.(\d+)\.(\d+)\.zip$/;

/**
 * The zips in public/downloads with their size and SHA-256, keyed by site path, as next.config.js worked them out
 * from the files when the site was built. The Worker serves public/ as static assets, so a page it rebuilds can
 * neither list nor read them. Null outside a Next build (tests, scripts), where the folder itself is read.
 */
export function builtDownloads(): Record<string, { size: number; sha256: string }> | null {
  const json = process.env.EVERLOOT_DOWNLOADS;
  return json ? JSON.parse(json) : null;
}

/**
 * The newest addon zip that the site actually serves. The upload page and its structured data both read this,
 * so the version and the download link cannot disagree with the file, or with each other.
 */
export function latestAddonRelease(dir = join(process.cwd(), "public", "downloads")): AddonRelease | null {
  let files: string[];
  try {
    const built = builtDownloads();
    files = built ? Object.keys(built).map((path) => path.replace(/^\/downloads\//, "")) : readdirSync(dir);
  } catch {
    return null;
  }
  // The link is rebuilt from the numbers, never copied from the file name, and a name the numbers would not
  // rebuild exactly (a leading zero) is skipped, so the link always names a file that is there.
  const found = files
    .map((file) => {
      const m = NAME.exec(file);
      const v = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
      return v && file === `Everloot-${v.join(".")}.zip` ? v : null;
    })
    .filter((v): v is number[] => v !== null)
    .sort((a, b) => {
      for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] - a[i];
      return 0;
    })[0];
  if (!found) return null;
  const version = found.join(".");
  return { version, downloadPath: `/downloads/Everloot-${version}.zip` };
}
