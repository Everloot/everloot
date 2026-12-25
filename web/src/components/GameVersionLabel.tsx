import Link from "@/components/Link";
import { CURRENT_VERSION } from "@/lib/game-version";
import buildsFile from "../../../kb/changes/builds.json";
import { utcDay } from "@/lib/time";

const newest = buildsFile.builds.filter((b) => b.product === CURRENT_VERSION.product)
  .sort((a, b) => b.firstSeen.localeCompare(a.firstSeen))[0];

/** The file extraction and the build watch describe different reads, even when their builds match. */
/** `linkClassName` adds to both links, e.g. the footer's phone touch area. */
export default function GameVersionLabel({ className = "", linkClassName = "", compact = false }: { className?: string; linkClassName?: string; compact?: boolean }) {
  const version = CURRENT_VERSION.build;
  const filesTitle = `The game files Everloot reads: build ${version ?? "unknown"}.`;
  const newestTitle = `The newest WoW: Forever build first seen by Everloot${newest ? `: ${newest.version} on ${utcDay(newest.firstSeen)}` : ": none recorded"}.`;
  return (
    <div className={className}>
      <div className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-panel py-1 text-xs text-fg-2 ${compact ? "px-2" : "px-3"}`}>
        <Link href={version ? `/changes?show=builds&q=${version}` : "/methodology#files"} title={filesTitle} className={`hover:text-fg hover:underline ${linkClassName}`}>{compact ? "Files" : "files read"} {version?.split(".").at(-1) ?? "unknown"}</Link>
        {" \u00b7 "}
        <Link href="/changes" title={newestTitle} className={`hover:text-fg hover:underline ${linkClassName}`}>{compact ? "Latest" : "newest seen"} {newest?.buildId ?? "unknown"}</Link>
      </div>
    </div>
  );
}
