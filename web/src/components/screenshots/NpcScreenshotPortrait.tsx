"use client";

import { useEffect, useState } from "react";
import { SCREENSHOTS_ROUTE, screenshotFileHref, type GalleryScreenshot } from "@/lib/screenshots-shared";

/** The gallery source is public and moderated. Keep its photos out of the cached entity HTML. */
export default function NpcScreenshotPortrait({ id, name }: { id: number; name: string }) {
  const [photo, setPhoto] = useState<GalleryScreenshot | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${SCREENSHOTS_ROUTE}?type=npc&id=${id}`, { credentials: "omit", signal: controller.signal });
        if (!response.ok) return;
        const { screenshots } = await response.json() as { screenshots: GalleryScreenshot[] };
        if (!controller.signal.aborted) setPhoto(screenshots[0] ?? null);
      } catch {
        // The header fits without the portrait while the gallery is unavailable.
      }
    }
    void load();
    return () => controller.abort();
  }, [id]);

  if (photo === null) return null;
  const href = screenshotFileHref(photo.id);
  return (
    <figure className="w-14 shrink-0 sm:w-16">
      <a href={href} aria-label={`View full-size screenshot of ${name}`} className="block rounded-control">
        {/* eslint-disable-next-line @next/next/no-img-element -- the screenshot service already sized this WebP */}
        <img src={href} alt={`Screenshot of ${name}`} width={photo.width} height={photo.height} loading="lazy" decoding="async"
          className="block aspect-square w-full rounded-control border border-line bg-panel object-contain" />
      </a>
      {photo.author && <figcaption className="mt-1 truncate text-xs text-muted" title={`@${photo.author}`}>@{photo.author}</figcaption>}
    </figure>
  );
}
