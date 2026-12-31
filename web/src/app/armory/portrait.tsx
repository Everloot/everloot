"use client";

import { useState } from "react";

export default function Portrait({ src, name, compact = false, fallback }: {
  src: string | null; name: string; compact?: boolean; fallback?: string;
}) {
  const [failedAvatar, setFailedAvatar] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);
  const avatar = src && !failedAvatar ? src : !failedFallback ? fallback : undefined;
  const size = compact ? "size-10 text-meta" : "size-16 text-2xl sm:size-24";
  return <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-card border border-edge bg-canvas font-mono text-fg-2 ${size}`} aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {avatar ? <img src={avatar} alt="" width={compact ? 40 : 96} height={compact ? 40 : 96} loading={compact ? "lazy" : undefined} decoding="async" onError={() => {
        if (avatar === src && !failedAvatar) setFailedAvatar(true);
        else setFailedFallback(true);
      }}
        className="h-full w-full object-cover" /> : name.slice(0, 2).toUpperCase()}
  </div>;
}
