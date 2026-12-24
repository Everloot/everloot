"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";

/** The bundle rows, only as many as are filled in (at least one), and a button for the next blank one. */
export function BundleRows({ filled, children }: { filled: number; children: ReactNode }) {
  const rows = Children.toArray(children);
  const [shown, setShown] = useState(Math.max(1, filled));
  const list = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  // The new row is what the visitor asked for, so typing starts in it.
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.lastElementChild?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
  }, [shown]);
  return <>
    <div ref={list} className="space-y-3">{rows.slice(0, shown)}</div>
    {shown < rows.length && <button type="button" className="btn btn-sm" onClick={() => { added.current = true; setShown(shown + 1); }}>+ Add bundle</button>}
  </>;
}

/** Opens a closed section when the browser refuses a value in it: it cannot point at a field nobody can see. */
export function OpenOnInvalid({ children }: { children: ReactNode }) {
  return <div onInvalidCapture={(event) => {
    const section = (event.target as HTMLElement).closest("details");
    if (section) section.open = true;
  }}>{children}</div>;
}
