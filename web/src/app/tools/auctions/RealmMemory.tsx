"use client";

import Link from "@/components/Link";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { RealmName } from "./RealmName";

/**
 * The realm and house the player last picked in any realm and house picker, as JSON:
 * `{"realm":"<slug>","name":"<realm name>","house":"alliance"|"horde"|"neutral"|null}`. It stays in this browser;
 * nothing is sent anywhere. Only a pick is written: opening a link shows its realm and leaves this as it was.
 */
export const REALM_MEMORY_KEY = "everloot.market.realm.v1";

interface Remembered { realm: string; name: string; house: string | null }

/** The remembered choice, when it is one this page lists. Its house is kept only where the page offers it. */
export function rememberedChoice(raw: string | null, known: readonly string[], houses: readonly string[]): Remembered | null {
  let value: Partial<Remembered> | null;
  try { value = JSON.parse(raw ?? "null") as Partial<Remembered> | null; } catch { return null; }
  if (!value || typeof value.realm !== "string" || typeof value.name !== "string" || !known.includes(value.realm)) return null;
  return { realm: value.realm, name: value.name, house: typeof value.house === "string" && houses.includes(value.house) ? value.house : null };
}

/** The page's own address with the remembered realm, and its house unless the address names one. */
export function rememberedHref(href: string, choice: Remembered): string {
  const url = new URL(href);
  url.searchParams.set("realm", choice.realm);
  if (choice.house && !url.searchParams.has("house")) url.searchParams.set("house", choice.house);
  return url.toString();
}

function read(): string | null {
  try { return window.localStorage.getItem(REALM_MEMORY_KEY); } catch { return null; }
}

/** The remembered realm's slug, whether or not this page lists it. */
export function rememberedRealm(): string | null {
  try {
    const realm = (JSON.parse(read() ?? "null") as Partial<Remembered> | null)?.realm;
    return typeof realm === "string" ? realm : null;
  } catch { return null; }
}

/** Saves a realm the player picked, with the house beside it; null forgets the choice. */
export function rememberRealm(choice: Remembered | null) {
  try {
    if (choice) window.localStorage.setItem(REALM_MEMORY_KEY, JSON.stringify(choice));
    else window.localStorage.removeItem(REALM_MEMORY_KEY);
  } catch { /* A blocked preference changes nothing on the page. */ }
}

/** Saves a house picked on `realm`. A house is not a realm pick, so on any realm but the remembered one it saves nothing. */
export function rememberHouse(realm: string | null, house: string | null) {
  if (!realm) return;
  const saved = rememberedChoice(read(), [realm], []);
  if (saved) rememberRealm({ ...saved, house });
}

/**
 * The picker's own box, which saves what the player picks in it as they pick it. Its links are told apart by address:
 * `realms` for the realm menu, `houses` for the house tabs. A click that opens a new tab is a pick too.
 */
export function RealmPicks({ realm, house, realms, houses, className, children }: {
  /** The realm and house the page shows. */
  realm: string | null;
  house: string | null;
  realms: readonly { href: string; slug: string; name: string }[];
  houses: readonly { href: string; house: string | null }[];
  className?: string;
  children: ReactNode;
}) {
  function pick(event: MouseEvent<HTMLDivElement>) {
    if (event.type === "auxclick" && event.button !== 1) return;
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!link) return;
    const href = link.getAttribute("href");
    // The current realm's link and the current house's tab share an address, so the menu decides which one it was.
    if (link.closest('[data-filter="realm"]')) {
      const chosen = realms.find((r) => r.href === href);
      if (chosen) rememberRealm({ realm: chosen.slug, name: chosen.name, house });
    } else {
      const chosen = houses.find((h) => h.href === href);
      if (chosen) rememberHouse(realm, chosen.house);
    }
  }
  return <div data-realm-house-picker className={className} onClickCapture={pick} onAuxClickCapture={pick}>{children}</div>;
}

/**
 * Offers the remembered realm on a page opened with none: `redirect` reloads it with `?realm=` (and `?house=` when the page names none), keeping its other parameters and its anchor;
 * `link` shows a link to that realm's Auction House page, for the all-realms list, which is a page of its own;
 * `save` offers nothing, for a page whose link already names what to show another way.
 * It never writes the choice: RealmPicks does, when the player picks.
 * Only a realm the page lists and a house it offers are used, so a realm that went quiet is not forced on anyone.
 */
export default function RealmMemory({ realm, known, houses, mode, linkBase }: {
  /** The page's realm slug, null when the page has none; a page with a realm never offers another. */
  realm: string | null;
  known: readonly string[];
  houses: readonly string[];
  mode: "redirect" | "link" | "save";
  /** For `link`: the realm pages' base path; the slug follows it. */
  linkBase?: string;
}) {
  const [offer, setOffer] = useState<Remembered | null>(null);
  // Strings, not the arrays and object, so a re-render with the same choice does not run the effect again.
  const knownKey = known.join(" ");
  const housesKey = houses.join(" ");
  useEffect(() => {
    if (realm !== null) {
      setOffer(null);
      return;
    }
    if (mode === "save") return;
    const saved = rememberedChoice(read(), knownKey.split(" "), housesKey.split(" "));
    if (!saved) return;
    if (mode === "link") setOffer(saved);
    else window.location.replace(rememberedHref(window.location.href, saved));
  }, [realm, knownKey, housesKey, mode]);
  if (!offer || !linkBase) return null;
  const href = `${linkBase}/${encodeURIComponent(offer.realm)}${offer.house ? `?house=${offer.house}` : ""}`;
  return (
    <p data-realm-memory className="text-meta text-fg-2">
      Your last realm: <Link href={href} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg"><RealmName name={offer.name} /></Link>
    </p>
  );
}
