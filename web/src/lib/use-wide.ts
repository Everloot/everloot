import { useSyncExternalStore } from "react";

// Tailwind's `sm`, where the tables stop being phone lists.
const WIDE = "(min-width: 640px)";
const query = () => (typeof matchMedia === "function" ? matchMedia(WIDE) : undefined);

function subscribe(changed: () => void): () => void {
  const wide = query();
  wide?.addEventListener?.("change", changed);
  return () => wide?.removeEventListener?.("change", changed);
}

/** Whether the window is at least as wide as Tailwind's `sm`. False on the server and until the page hydrates. */
export const useWide = (): boolean => useSyncExternalStore(subscribe, () => query()?.matches ?? false, () => false);
