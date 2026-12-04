"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { rememberRouteScroll } from "@/lib/route-scroll";

type Props = ComponentProps<typeof NextLink>;

const DATABASE = /^\/database(?:[/?#]|$)/;

/**
 * Whether a link may prefetch. /database/* sits behind an edge rate limit (10 requests per 10 s per IP) and a bot
 * challenge, so a page full of database links prefetching on view or hover gets the visitor rate limited before they
 * click anything. Those links load only when clicked; every other link keeps what its caller asked for.
 */
export function prefetchFor(href: Props["href"], requested: Props["prefetch"]): Props["prefetch"] {
  const path = typeof href === "string" ? href : href.pathname ?? "";
  return DATABASE.test(path) ? false : requested;
}

/** Shared link behavior for prefetching and clearing the sticky header on new pages. */
export default function Link({ href, as, prefetch, scroll, onNavigate, ...rest }: Props) {
  return <NextLink href={href} as={as} prefetch={prefetchFor(href, prefetch)} scroll={scroll} {...rest} onNavigate={(event) => {
    let cancelled = false;
    onNavigate?.({ preventDefault() { cancelled = true; event.preventDefault(); } });

    const target = as ?? href;
    const url = new URL(typeof target === "string" ? target : target.pathname ?? "", window.location.href);
    const hasFragment = url.hash || (typeof target !== "string" && target.hash);
    rememberRouteScroll(!cancelled && scroll !== false && !hasFragment && url.pathname !== window.location.pathname
      ? url.pathname : undefined);
  }} />;
}
