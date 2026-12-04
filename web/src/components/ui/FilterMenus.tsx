"use client";

import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";

/**
 * The root of a FilterBar. The dropdowns are native <details>, which open and close without JavaScript; this adds
 * what a <details> lacks and the header menus have: Escape closes the dropdown you are in and returns focus to its
 * button, a press outside closes the open ones, and focus leaving a dropdown (Tab past its last choice) closes it,
 * so an open list never covers what focus moved to. Escape also closes the phone's outer "Filters" sheet
 * and focuses its checkbox when there is no open dropdown at the focused element.
 */
export default function FilterMenus({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      for (const menu of bar.current?.querySelectorAll<HTMLDetailsElement>("details[data-filter][open]") ?? [])
        if (!menu.contains(event.target as Node)) menu.open = false;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  // relatedTarget is null when the window itself loses focus: the dropdown stays as it was.
  const onBlur = (event: FocusEvent) => {
    const menu = (event.target as Element).closest<HTMLDetailsElement>("details[data-filter]");
    const next = event.relatedTarget;
    if (menu?.open && next instanceof Node && !menu.contains(next)) menu.open = false;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    const menu = (event.target as Element).closest<HTMLDetailsElement>("details[data-filter]");
    if (menu?.open) {
      event.stopPropagation();
      menu.open = false;
      menu.querySelector("summary")?.focus();
      return;
    }
    const sheet = bar.current?.querySelector<HTMLInputElement>("input[data-filter-sheet]:checked");
    if (!sheet || getComputedStyle(sheet).display === "none") return;
    event.preventDefault();
    event.stopPropagation();
    for (const dropdown of bar.current?.querySelectorAll<HTMLDetailsElement>("details[data-filter][open]") ?? []) dropdown.open = false;
    sheet.checked = false;
    sheet.focus();
  };
  return (
    <div ref={bar} role="group" aria-label={label} data-filter-bar className={className} onKeyDown={onKeyDown} onBlur={onBlur}>
      {children}
    </div>
  );
}
