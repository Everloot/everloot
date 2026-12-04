"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export default function NewsTableScroll({ label, children }: { label: string; children: ReactNode }) {
  const region = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const scroller = region.current;
    if (!scroller) return;
    const measure = () => setOverflows(scroller.scrollWidth > scroller.clientWidth);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(scroller);
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  return (
    <div className="min-w-0">
      {overflows && (
        <div id={hintId} className="mb-1.5 flex items-center justify-end gap-2 text-xs font-medium text-fg-2">
          Scroll sideways for more columns <span aria-hidden="true">{"\u2194"}</span>
        </div>
      )}
      <div ref={region} data-wiki-table role="region" aria-label={label} aria-describedby={overflows ? hintId : undefined} tabIndex={0} className="max-w-full overflow-x-auto rounded-card border border-line focus-visible:outline-accent">
        {children}
      </div>
    </div>
  );
}
