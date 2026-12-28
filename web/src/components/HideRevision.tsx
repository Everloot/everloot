import { HIDE_REVISION_META, HIDE_REVISION_NONE, HIDE_REVISION_UNKNOWN, HIDE_REVISION_UNREAD } from "@/lib/cf-edge-cache";
import type { HomeLadderRead } from "@/lib/home-live";

/**
 * Names the hide counter the home page's guild ladder was read under, so the Worker's edge cache keeps the page only
 * under that number (src/lib/cf-edge-cache.ts). Undefined is no ladder (guild pages off), null a failed read. Shows nothing.
 */
export default function HideRevision({ ladder }: { ladder: Pick<HomeLadderRead, "hideRevision"> | null | undefined }) {
  const content = ladder === undefined ? HIDE_REVISION_NONE
    : ladder === null ? HIDE_REVISION_UNREAD
    : ladder.hideRevision ?? HIDE_REVISION_UNKNOWN;
  return <meta name={HIDE_REVISION_META} content={content} />;
}
