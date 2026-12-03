"use client";

import { useState } from "react";

export default function Portrait({ src, name, render }: { src: string | null; name: string; render?: string }) {
  const [failedRender, setFailedRender] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState(false);
  const full = failedRender ? undefined : render;
  return <div className={`flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-card border border-edge bg-canvas font-mono text-2xl text-fg-2 ${full ? "sm:h-36 sm:w-36" : "sm:h-24 sm:w-24"}`} aria-hidden="true">
    {src && !failedAvatar ? <picture className="block h-full w-full">
      {full && <source media="(min-width: 640px)" srcSet={full} />}
      {/* Keep the small avatar on phones and on an unavailable full render. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={112} height={112} decoding="async" onError={(event) => event.currentTarget.currentSrc === full ? setFailedRender(true) : setFailedAvatar(true)}
        className={`h-full w-full object-cover ${full ? "sm:object-contain" : ""}`} />
    </picture> : name.slice(0, 2).toUpperCase()}
  </div>;
}
