"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePopupPosition } from "./usePopupPosition";

/** A focusable explanation. A fixed portal keeps it clear of table scroll containers. */
export default function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const position = usePopupPosition(anchor, popup);
  const cancelHide = () => { if (timer.current) clearTimeout(timer.current); };
  const hideSoon = () => {
    cancelHide();
    if (document.activeElement !== button.current) timer.current = setTimeout(() => setAnchor(null), 150);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (!anchor) return;
    const close = () => { cancelHide(); setAnchor(null); };
    const dismiss = (event: PointerEvent) => {
      if (!button.current?.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) {
        close();
      }
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [anchor]);
  const show = () => {
    cancelHide();
    setAnchor(button.current);
  };
  return (
    <>
      <button ref={button} type="button" aria-label={label} aria-describedby={id}
        className="min-h-8 rounded-control text-inherit underline decoration-dotted underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        onFocus={show} onBlur={() => { cancelHide(); setAnchor(null); }} onMouseEnter={show} onMouseLeave={hideSoon}
        onClick={show}>
        {children}
      </button>
      {!anchor && <span id={id} className="sr-only">{label}</span>}
      {anchor && createPortal(
        <span ref={popup} id={id} role="tooltip" className="fixed z-50 w-[min(18rem,calc(100%-16px))] overflow-y-auto overscroll-contain rounded-control border border-edge bg-panel p-3 text-sm font-normal text-fg [overflow-wrap:anywhere]" style={position}
          onMouseEnter={cancelHide} onMouseLeave={hideSoon}>{label}</span>, document.body,
      )}
    </>
  );
}
