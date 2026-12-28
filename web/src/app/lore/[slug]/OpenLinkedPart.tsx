"use client";

import { useEffect } from "react";

/** Opens the closed part an "On this page" link (or the address) points at. Without JavaScript the link still scrolls to it. */
export default function OpenLinkedPart() {
  useEffect(() => {
    const open = (hash: string) => {
      const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
      if (target instanceof HTMLDetailsElement) target.open = true;
    };
    const fromAddress = () => open(window.location.hash);
    // A second click on the same link changes no address, so clicks are read too.
    const fromClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#part-"]') : null;
      if (link) open(link.hash);
    };
    fromAddress();
    window.addEventListener("hashchange", fromAddress);
    document.addEventListener("click", fromClick);
    return () => {
      window.removeEventListener("hashchange", fromAddress);
      document.removeEventListener("click", fromClick);
    };
  }, []);
  return null;
}
