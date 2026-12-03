"use client";

import { useState } from "react";

export default function Portrait({ src, name, render, compact = false, fallback }: {
  src: string | null; name: string; render?: string; compact?: boolean; fallback?: string;
}) {
  const [failedRender, setFailedRender] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);
  const full = failedRender ? undefined : render;
  const avatar = src && !failedAvatar ? src : !failedFallback ? fallback : undefined;
  const size = compact ? "size-10 text-meta" : `h-20 w-20 text-2xl ${full ? "sm:h-36 sm:w-36" : "sm:h-24 sm:w-24"}`;
  return <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-card border border-edge bg-canvas font-mono text-fg-2 ${size}`} aria-hidden="true">
    {avatar ? <picture className="block h-full w-full">
      {full && <source media="(min-width: 640px)" srcSet={full} />}
      {/* Keep the small avatar on phones and on an unavailable full render. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={avatar} alt="" width={compact ? 40 : 112} height={compact ? 40 : 112} loading={compact ? "lazy" : undefined} decoding="async" onError={(event) => {
        if (event.currentTarget.currentSrc === full) setFailedRender(true);
        else if (avatar === src && !failedAvatar) setFailedAvatar(true);
        else setFailedFallback(true);
      }}
        className={`h-full w-full object-cover ${full ? "sm:object-contain" : ""}`} />
    </picture> : name.slice(0, 2).toUpperCase()}
  </div>;
}
