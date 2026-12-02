"use client";

import { useEffect, useState } from "react";
import type { SiteCard } from "@/lib/site-card";
import { CardPopup, GameCard, type CardContent } from "./GameCard";

// The in-game card on every link to an item, NPC, quest, object, spell or vendor page, or to one of the game-file entry
// pages (achievement, faction, title, quest chain, zone, dungeon or raid, item set, mount, companion pet, currency,
// holiday, hunter pet family, boss), mounted once in the root layout. It
// listens on the document, so a list, a search result, the type-ahead or a link inside a page needs nothing of
// its own: any <a href="/database/items/123"> gets the card. A pointer resting on the link for SHOW_DELAY or
// keyboard focus opens it when the card arrives, at once when it was asked for before. A card that would only repeat
// the name the link already shows does not open: it would say nothing and cover the next row. Leaving, blurring or Escape
// closes it. Touch gets none and asks for none: a tap goes to the page. The card is the link's description while
// open. It appears without motion, so there is nothing for reduced motion to turn off, and it sits in a fixed layer
// over the page, so it moves nothing on it. Links that already carry their own card (ItemTip, SpellTip) are left alone.

const PATH = /^\/database\/(items|npcs|quests|objects|spells|vendors|item-sets)\/([1-9]\d{0,9})\/?$/;
// The game-file entry pages, whose address adds the name's words after the id ("627-explore-dun-morogh").
const SLUG_PATH = /^\/database\/(achievements|factions|titles|quest-chains|zones|instances|mounts|pets|currencies|holidays|pet-families|bosses)\/([1-9]\d{0,9})(?:-[a-z0-9-]*)?\/?$/;
const TYPE = {
  items: "item", npcs: "npc", quests: "quest", objects: "object", spells: "spell", vendors: "vendor", "item-sets": "item-set",
  achievements: "achievement", factions: "faction", titles: "title", "quest-chains": "chain", zones: "zone", instances: "instance",
  mounts: "mount", pets: "pet", currencies: "currency", holidays: "holiday", "pet-families": "family", bosses: "boss",
} as const;
/**
 * How long the pointer rests on a link before its card is asked for and shown, so a pointer crossing a list asks
 * nothing. Short: the frame shows at once, and a card asked for before needs no request.
 */
export const SHOW_DELAY = 80;
export const CARD_ID = "hover-card";
const LEAVE_DELAY = 150;
/** Links inside these keep their own card, or are the card. */
const OWN_CARD = "[data-item-tip], [data-spell-tip], [data-hover-card], [data-no-hover-card]";

/** The card a link points at ("item/123"), or null: same-site links to a supported page type, not this page. */
export function cardKey(link: HTMLAnchorElement): string | null {
  let url: URL;
  try { url = new URL(link.href, window.location.href); } catch { return null; }
  if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return null;
  const m = PATH.exec(url.pathname) ?? SLUG_PATH.exec(url.pathname);
  return m ? `${TYPE[m[1] as keyof typeof TYPE]}/${m[2]}` : null;
}

/** A map that keeps at most `limit` entries: reading or writing one makes it the newest, and the oldest goes first. */
export class Lru<K, V> {
  private readonly entries = new Map<K, V>();
  constructor(readonly limit: number) {}
  get size() { return this.entries.size; }
  has(key: K) { return this.entries.has(key); }
  get(key: K): V | undefined {
    if (!this.entries.has(key)) return undefined;
    const value = this.entries.get(key) as V;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }
  set(key: K, value: V) {
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value as K);
  }
  clear() { this.entries.clear(); }
}

/** How many cards a visit keeps: a few long lists' worth, a few hundred kilobytes at most. */
export const CARD_LIMIT = 300;
/** How long after a failed answer (a 503 while storage is down, a network error) a hover asks for that card again. */
export const RETRY_DELAY = 5_000;
// The cards asked for this visit; null is a 404 (unreported or unreleased: never a card). A failure is not kept.
const cards = new Lru<string, SiteCard | null>(CARD_LIMIT);
// When a card's answer last failed: a hover within RETRY_DELAY asks nothing, the next one after it asks again.
const failed = new Lru<string, number>(CARD_LIMIT);
// A card on its way: a second hover meanwhile waits for the same answer instead of asking again.
const asking = new Map<string, Promise<SiteCard | null>>();
/** For tests. */
export const forgetCards = () => { cards.clear(); failed.clear(); asking.clear(); };

/**
 * The card, from this visit's cards or asked for once. A request is not cancelled when the pointer leaves: the
 * pointer rested on the link, so the answer is kept for the next hover.
 */
export function cardFor(key: string): Promise<SiteCard | null> {
  if (cards.has(key)) return Promise.resolve(cards.get(key) ?? null);
  const failedAt = failed.get(key);
  if (failedAt !== undefined && Date.now() - failedAt < RETRY_DELAY) return Promise.resolve(null);
  let asked = asking.get(key);
  if (!asked) {
    const fail = () => { failed.set(key, Date.now()); return null; };
    asked = fetch(`/card/${key}`)
      .then(async (res) => {
        // Only a 404 says there is no card; a 503 says the card could not be read this time.
        if (res.status === 404) { cards.set(key, null); return null; }
        if (!res.ok) return fail();
        const card = ((await res.json()) as { card?: SiteCard }).card ?? null;
        cards.set(key, card);
        return card;
      })
      .catch(fail)
      .finally(() => asking.delete(key));
    asking.set(key, asked);
  }
  return asked;
}

/** A card with nothing but its name: no icon, no lines, no players' numbers, no note and no source line. */
export const nameOnly = (card: CardContent) =>
  !card.icon && card.lines.length === 0 && !card.evidence && !card.missing && !card.taught && !card.foot;

const squash = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
/** The card would say only what the link already says ("Linen Bandage" on a link reading Linen Bandage). */
const repeatsLink = (card: CardContent, link: HTMLAnchorElement) =>
  nameOnly(card) && squash(`${link.textContent ?? ""} ${link.getAttribute("aria-label") ?? ""}`).includes(squash(card.title));

const linkIn = (target: EventTarget | null): HTMLAnchorElement | null => {
  const el = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
  return el && !el.closest(OWN_CARD) ? el : null;
};

export default function HoverCards() {
  const [open, setOpen] = useState<{ anchor: HTMLAnchorElement; x: number | null; card: CardContent } | null>(null);

  useEffect(() => {
    let current: { anchor: HTMLAnchorElement; timer?: ReturnType<typeof setTimeout>; described: string | null; keyboard: boolean; shown?: boolean } | null = null;
    let leaveTimer: ReturnType<typeof setTimeout> | undefined;
    let pressed: { anchor: HTMLAnchorElement; at: number } | null = null;
    const inCard = (target: EventTarget | null) =>
      target instanceof Element && target.closest(`#${CARD_ID}`) !== null;

    const close = () => {
      clearTimeout(leaveTimer);
      if (!current) return;
      clearTimeout(current.timer);
      const { anchor, described } = current;
      if (described === null) anchor.removeAttribute("aria-describedby");
      else anchor.setAttribute("aria-describedby", described);
      current = null;
      setOpen(null);
    };

    const start = (anchor: HTMLAnchorElement, x: number | null) => {
      if (current?.anchor === anchor) return;
      close();
      const key = cardKey(anchor);
      if (!key) return;
      const previewName = key.startsWith("item/") ? anchor.dataset.itemPreview : undefined;
      const previewIcon = previewName ? anchor.querySelector("img[data-game-icon]")?.getAttribute("src") : null;
      const described = anchor.getAttribute("aria-describedby");
      const mine: NonNullable<typeof current> = { anchor, described, keyboard: x === null };
      const show = (card: CardContent) => {
        if (current !== mine || !anchor.isConnected || repeatsLink(card, anchor)) return;
        mine.shown = true;
        anchor.setAttribute("aria-describedby", described ? `${described} ${CARD_ID}` : CARD_ID);
        setOpen({ anchor, x, card });
      };
      mine.timer = setTimeout(() => {
        // A profession link already has its exact artwork. Show it while the rest of the card loads.
        if (previewName && previewIcon) show({ title: previewName, icon: previewIcon, lines: [], foot: null });
        void cardFor(key).then((card) => {
          if (card) show(!card.icon && previewIcon ? { ...card, icon: previewIcon } : card);
        });
      }, SHOW_DELAY);
      current = mine;
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (inCard(e.target)) { clearTimeout(leaveTimer); return; }
      const link = linkIn(e.target);
      if (link) {
        clearTimeout(leaveTimer);
        start(link, e.clientX);
      }
    };
    const onOut = (e: PointerEvent) => {
      if (!current || current.keyboard || !(e.target instanceof Node)) return;
      if (!current.anchor.contains(e.target) && !inCard(e.target)) return;
      if ((e.relatedTarget instanceof Node && current.anchor.contains(e.relatedTarget)) || inCard(e.relatedTarget)) return;
      if (!current.shown) { close(); return; }
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(close, LEAVE_DELAY);
    };
    const onDown = (e: PointerEvent) => {
      const anchor = linkIn(e.target);
      pressed = anchor ? { anchor, at: Date.now() } : null;
      if (!inCard(e.target)) close();
    };
    const onFocus = (e: FocusEvent) => {
      // A click or a tap focuses the link too: that is not keyboard focus (a hover already shows the card).
      const link = linkIn(e.target);
      if (link && !(pressed?.anchor === link && Date.now() - pressed.at < 1000)) start(link, null);
    };
    const onBlur = (e: FocusEvent) => { if (current && e.target === current.anchor) close(); };
    // Escape closes the card wherever focus is; Enter follows the link, so the card goes with the page.
    const onKey = (e: KeyboardEvent) => {
      pressed = null;
      if (e.key === "Escape" || e.key === "Enter") close();
    };

    // Scrolling closes a card opened by the pointer, which is no longer over its link. Focus scrolls the link into
    // view, so a scroll then is how the card was reached: it stays and follows the link.
    const onScroll = (event: Event) => {
      if (!current?.keyboard && !inCard(event.target)) close();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("popstate", close);
    return () => {
      close();
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("popstate", close);
    };
  }, []);

  if (!open) return null;
  return (
    <CardPopup anchor={open.anchor} x={open.x} id={CARD_ID}>
      <GameCard card={open.card} />
    </CardPopup>
  );
}
