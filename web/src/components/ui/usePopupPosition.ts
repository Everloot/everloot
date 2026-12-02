import { useLayoutEffect, useState, type RefObject } from "react";

const MARGIN = 8;
const GAP = 6;

/** Place a fixed tooltip below its anchor, flipping above when that side gives it more room. */
export function usePopupPosition(anchor: HTMLElement | null, popup: RefObject<HTMLElement | null>, pointerX: number | null = null) {
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    const element = popup.current;
    if (!anchor || !element) { setPosition(null); return; }
    const place = () => {
      if (!anchor.isConnected) { setPosition(null); return; }
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
      const trigger = anchor.getBoundingClientRect();
      const { width, height } = element.getBoundingClientRect();
      const fullHeight = Math.max(height, element.scrollHeight + element.offsetHeight - element.clientHeight);
      const start = pointerX === null ? trigger.left : Math.min(pointerX, trigger.right - GAP);
      const left = Math.max(MARGIN, Math.min(start, viewportWidth - width - MARGIN));
      const below = Math.max(MARGIN, trigger.bottom + GAP);
      const above = Math.min(viewportHeight - MARGIN, trigger.top - GAP);
      const roomBelow = Math.max(0, viewportHeight - MARGIN - below);
      const roomAbove = Math.max(0, above - MARGIN);
      const openBelow = fullHeight <= roomBelow || roomBelow >= roomAbove;
      const maxHeight = openBelow ? roomBelow : roomAbove;
      const top = openBelow ? below : above - Math.min(fullHeight, maxHeight);
      setPosition((previous) => previous?.left === left && previous.top === top && previous.maxHeight === maxHeight
        ? previous : { left, top, maxHeight });
    };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node && element.contains(event.target))) place();
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(element);
    observer?.observe(anchor);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [anchor, popup, pointerX]);

  return position ?? { visibility: "hidden" as const };
}
