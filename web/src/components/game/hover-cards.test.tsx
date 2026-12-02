// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import HoverCards, { CARD_ID, forgetCards, Lru, nameOnly, RETRY_DELAY, SHOW_DELAY } from "./HoverCards";

const THUNDERFURY = {
  type: "item", id: 19019, title: "Thunderfury, Blessed Blade of the Windseeker", quality: 5,
  icon: "https://assets.everloot.app/b/icons/1.webp", lines: ["Binds when picked up", "+[?] Agility"],
  foot: "Name from the Warcraft Wiki · Found in game files, unconfirmed · build 70450",
};

let container: HTMLDivElement;
let root: Root;
let fetcher: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  forgetCards();
  fetcher = vi.fn(async (url: string) => (url.endsWith("/item/19019")
    ? new Response(JSON.stringify({ ok: true, card: THUNDERFURY }), { status: 200 })
    : new Response(JSON.stringify({ ok: false }), { status: 404 })));
  vi.stubGlobal("fetch", fetcher);
  container = document.createElement("div");
  container.innerHTML = '<a href="/database/items/19019">Thunderfury</a> <a href="/database/items/99999">Item 99999</a> <a href="/lore/1-thrall">Thrall</a>';
  document.body.append(container);
  const mount = document.createElement("div");
  document.body.append(mount);
  root = createRoot(mount);
  await act(async () => root.render(<HoverCards />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const link = (href: string) => container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
const card = () => document.querySelector<HTMLElement>("[data-hover-card]");
/** A pointer event; jsdom may lack PointerEvent, so the type is set on a mouse event. */
function pointer(type: string, target: Element, pointerType = "mouse", relatedTarget: Element | null = null) {
  const e = new MouseEvent(type, { bubbles: true, clientX: 40, clientY: 20, relatedTarget });
  Object.defineProperty(e, "pointerType", { value: pointerType });
  target.dispatchEvent(e);
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

test("resting the pointer on an item link shows the in-game card: icon, name in its quality colour, the game's lines and where they come from", async () => {
  pointer("pointerover", link("/database/items/19019"));
  await wait(SHOW_DELAY - 10);
  expect(fetcher).not.toHaveBeenCalled();
  expect(card()).toBeNull();
  await wait(20);
  expect(fetcher).toHaveBeenCalledWith("/card/item/19019");
  const shown = card()!;
  expect(shown.getAttribute("role")).toBe("tooltip");
  expect(shown.querySelector("[data-tooltip-frame]")).not.toBeNull();
  expect(shown.querySelector("img")!.getAttribute("src")).toBe(THUNDERFURY.icon);
  const name = shown.querySelector("[data-tooltip-frame] p")!;
  expect(name.textContent).toBe(THUNDERFURY.title);
  expect(name.className).toContain("text-q-legendary");
  expect(shown.textContent).toContain("Binds when picked up");
  expect(shown.textContent).toContain("+[?] Agility");
  expect(shown.textContent).toContain("Name from the Warcraft Wiki");
  // The card describes the link while it is open.
  expect(link("/database/items/19019").getAttribute("aria-describedby")).toBe(CARD_ID);

  pointer("pointerout", link("/database/items/19019"), "mouse", document.body);
  await wait(150);
  expect(card()).toBeNull();
  expect(link("/database/items/19019").hasAttribute("aria-describedby")).toBe(false);
  // Asked once per page for the visit.
  pointer("pointerover", link("/database/items/19019"));
  await wait(SHOW_DELAY);
  expect(card()).not.toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("an id nobody reported (404) gets no card, and is not asked for again", async () => {
  pointer("pointerover", link("/database/items/99999"));
  await wait(SHOW_DELAY);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(card()).toBeNull();
  pointer("pointerout", link("/database/items/99999"), "mouse", document.body);
  pointer("pointerover", link("/database/items/99999"));
  await wait(SHOW_DELAY);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(card()).toBeNull();
});

test("a 503 (storage down) is not kept: no card now, and a hover after a short delay asks again and shows it", async () => {
  let down = true;
  fetcher.mockImplementation(async () => (down
    ? new Response(JSON.stringify({ ok: false }), { status: 503 })
    : new Response(JSON.stringify({ ok: true, card: THUNDERFURY }), { status: 200 })));
  const a = link("/database/items/19019");
  const hover = async () => {
    pointer("pointerout", a, "mouse", document.body);
    pointer("pointerover", a);
    await wait(SHOW_DELAY);
  };
  await hover();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(card()).toBeNull();
  // Straight back: not asked again yet, so a list crossed during an outage does not hammer it.
  down = false;
  await hover();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(card()).toBeNull();
  await wait(RETRY_DELAY);
  await hover();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(card()!.textContent).toContain(THUNDERFURY.title);
  // A network error is not kept either.
  fetcher.mockRejectedValueOnce(new TypeError("offline"));
  const other = link("/database/items/99999");
  pointer("pointerout", a, "mouse", document.body);
  pointer("pointerover", other);
  await wait(SHOW_DELAY);
  expect(fetcher).toHaveBeenCalledTimes(3);
  pointer("pointerout", other, "mouse", document.body);
  await wait(RETRY_DELAY);
  pointer("pointerover", other);
  await wait(SHOW_DELAY);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test("a profession item keeps its own artwork when the card is missing its icon or unavailable", async () => {
  const material = link("/database/items/19019");
  material.dataset.itemPreview = THUNDERFURY.title;
  material.innerHTML = `<img data-game-icon src="${THUNDERFURY.icon}" alt="">4 × Thunderfury`;
  let resolveCard!: (response: Response) => void;
  fetcher.mockReturnValueOnce(new Promise<Response>(resolve => { resolveCard = resolve; }));
  pointer("pointerover", material.querySelector("img")!);
  await wait(SHOW_DELAY);
  expect(card()?.querySelector("img")?.getAttribute("src")).toBe(THUNDERFURY.icon);
  await act(async () => resolveCard(new Response(JSON.stringify({ card: { ...THUNDERFURY, icon: null } }))));
  expect(card()?.querySelector("img")?.getAttribute("src")).toBe(THUNDERFURY.icon);
  expect(card()?.textContent).toContain("Binds when picked up");

  const other = link("/database/items/99999");
  other.dataset.itemPreview = "Practice Potion";
  other.innerHTML = '<img data-game-icon src="/practice-potion.webp" alt="">2 × Practice Potion';
  fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await act(async () => other.focus());
  await wait(SHOW_DELAY);
  expect(card()?.querySelector("img")?.getAttribute("src")).toBe("/practice-potion.webp");
  expect(card()?.textContent).toContain("Practice Potion");
  expect(card()?.textContent).not.toContain("Thunderfury");
});

test("keyboard focus shows the card and Escape hides it, with focus left on the link", async () => {
  const a = link("/database/items/19019");
  await act(async () => a.focus());
  await wait(SHOW_DELAY);
  expect(card()).not.toBeNull();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(0);
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(a);
});

test("the pointer can move from an item link onto its card to read it", async () => {
  const item = link("/database/items/19019");
  pointer("pointerover", item);
  await wait(SHOW_DELAY);
  const shown = card()!;
  pointer("pointerout", item, "mouse", shown);
  pointer("pointerover", shown, "mouse", item);
  await wait(200);
  expect(card()).toBe(shown);
  pointer("pointerout", shown, "mouse", document.body);
  await wait(150);
  expect(card()).toBeNull();
});

test("the focus a click gives a link is not keyboard focus: no card opens from it", async () => {
  const a = link("/database/items/19019");
  pointer("pointerdown", a);
  await act(async () => a.focus());
  await wait(SHOW_DELAY);
  expect(card()).toBeNull();
});

test("a click elsewhere does not block focus from opening an item card", async () => {
  pointer("pointerdown", document.body);
  await act(async () => link("/database/items/19019").focus());
  await wait(SHOW_DELAY);
  expect(card()).not.toBeNull();
});

test("a pointer that leaves before the delay asks for nothing; touch, other pages and links with their own card get none", async () => {
  pointer("pointerover", link("/database/items/19019"));
  await wait(50);
  pointer("pointerout", link("/database/items/19019"), "mouse", document.body);
  await wait(SHOW_DELAY);
  expect(fetcher).not.toHaveBeenCalled();

  pointer("pointerover", link("/database/items/19019"), "touch");
  pointer("pointerover", link("/lore/1-thrall"));
  await wait(SHOW_DELAY);
  expect(fetcher).not.toHaveBeenCalled();

  const own = document.createElement("span");
  own.setAttribute("data-item-tip", "");
  own.innerHTML = '<a href="/database/items/19019">Thunderfury</a>';
  container.append(own);
  pointer("pointerover", own.querySelector("a")!);
  await wait(SHOW_DELAY);
  expect(fetcher).not.toHaveBeenCalled();
  expect(card()).toBeNull();
});

test("the scroll that focus causes does not close the card; it still closes a card the pointer opened", async () => {
  const a = link("/database/items/19019");
  await act(async () => a.focus());
  window.dispatchEvent(new Event("scroll"));
  await wait(SHOW_DELAY);
  expect(card()).not.toBeNull();
  expect(a.getAttribute("aria-describedby")).toBe(CARD_ID);
  window.dispatchEvent(new Event("scroll"));
  await wait(0);
  expect(card()).not.toBeNull();
  await act(async () => a.blur());
  await wait(0);
  expect(card()).toBeNull();
  expect(a.hasAttribute("aria-describedby")).toBe(false);

  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  expect(card()).not.toBeNull();
  window.dispatchEvent(new Event("scroll"));
  await wait(0);
  expect(card()).toBeNull();
});

test("the icon sits inside the frame beside the name, and the footnote shows only while a line holds [?]", async () => {
  const NOTE = "[?] in a Use, Equip or Chance on hit line: a value the spell tables we read do not give.";
  const open = async (c: object) => {
    forgetCards();
    fetcher.mockImplementation(async () => new Response(JSON.stringify({ ok: true, card: c }), { status: 200 }));
    await act(async () => link("/database/items/19019").focus());
    await wait(SHOW_DELAY);
    return card()!;
  };
  const shown = await open({ ...THUNDERFURY, notes: [NOTE] });
  const frame = shown.querySelector("[data-tooltip-frame]")!;
  expect(frame.contains(shown.querySelector("img"))).toBe(true);
  expect(shown.querySelector("img")!.getAttribute("width")).toBe("48");
  const notes = shown.querySelector("[data-card-notes]")!;
  expect(notes.textContent).toBe(NOTE);
  expect(frame.contains(notes)).toBe(false);

  await act(async () => link("/database/items/19019").blur());
  const clean = await open({ ...THUNDERFURY, lines: ["Binds when picked up"], notes: [NOTE] });
  expect(clean.querySelector("[data-card-notes]")).toBeNull();
});

/** A fetch that answers only when the test says so. */
function held() {
  let answer!: (res: Response) => void;
  fetcher.mockImplementationOnce(() => new Promise<Response>((resolve) => { answer = resolve; }));
  return (card: object | null) => act(async () => {
    answer(card ? new Response(JSON.stringify({ ok: true, card }), { status: 200 }) : new Response("{}", { status: 404 }));
    await vi.advanceTimersByTimeAsync(0);
  });
}

// QA round 12: a card with nothing but the name repeated the link and covered the next row or the "All prices" link.
test("nothing opens until the card arrives (a frame would only repeat the link's name); then the card shows whole", async () => {
  const a = link("/database/items/19019");
  a.className = "text-q-legendary hover:underline";
  const answer = held();
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  expect(card()).toBeNull();
  expect(a.hasAttribute("aria-describedby")).toBe(false);

  await answer(THUNDERFURY);
  expect(a.getAttribute("aria-describedby")).toBe(CARD_ID);
  expect(card()!.querySelector("[data-tooltip-frame] p")!.textContent).toBe(THUNDERFURY.title);
  expect(card()!.querySelector("img")!.getAttribute("src")).toBe(THUNDERFURY.icon);
  expect(card()!.textContent).toContain("Binds when picked up");
});

test("a link with no card (404) shows nothing when the answer comes, and nothing on the next hover", async () => {
  const a = link("/database/items/99999");
  const answer = held();
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  expect(card()).toBeNull();
  await answer(null);
  expect(card()).toBeNull();
  expect(a.hasAttribute("aria-describedby")).toBe(false);
  pointer("pointerout", a, "mouse", document.body);
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  expect(card()).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("a card asked for while the pointer rested is kept after it leaves: the next hover shows it whole with no request", async () => {
  const a = link("/database/items/19019");
  const answer = held();
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  pointer("pointerout", a, "mouse", document.body);
  // Back on the link before the answer: the same request serves both hovers.
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  await answer(THUNDERFURY);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(card()!.querySelector("img")).not.toBeNull();
  pointer("pointerout", a, "mouse", document.body);
  await wait(150);

  pointer("pointerover", a);
  await wait(SHOW_DELAY - 1);
  expect(card()).toBeNull();
  await wait(1);
  // Whole at once: no frame first, no second request.
  expect(card()!.querySelector("img")!.getAttribute("src")).toBe(THUNDERFURY.icon);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("the visit's cards are a least-recently-used map: reading one keeps it, and the oldest goes past the limit", () => {
  const lru = new Lru<string, number>(2);
  lru.set("a", 1);
  lru.set("b", 2);
  expect(lru.get("a")).toBe(1);
  lru.set("c", 3);
  expect(lru.has("b")).toBe(false);
  expect([lru.get("a"), lru.get("c"), lru.size]).toEqual([1, 3, 2]);
  lru.set("a", 4);
  lru.set("d", 5);
  expect(lru.has("c")).toBe(false);
  expect(lru.get("a")).toBe(4);
  expect(lru.get("missing")).toBeUndefined();
});

test("a card that only repeats the name the link shows never opens, by pointer or by keyboard; one with tooltip content does", async () => {
  const BANDAGE = { type: "spell", id: 3275, title: "Linen Bandage", quality: null, icon: null, lines: [], foot: null };
  container.innerHTML = '<a href="/database/spells/3275">Linen Bandage</a> <a href="/database/spells/3276">Spell 3276</a>';
  fetcher.mockImplementation(async (url: string) => new Response(JSON.stringify({ ok: true, card: url.endsWith("/3275") ? BANDAGE : { ...BANDAGE, id: 3276 } }), { status: 200 }));
  const a = link("/database/spells/3275");
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(card()).toBeNull();
  expect(a.hasAttribute("aria-describedby")).toBe(false);
  // From the visit's cards too.
  pointer("pointerout", a, "mouse", document.body);
  await act(async () => a.focus());
  await wait(SHOW_DELAY);
  expect(card()).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => a.blur());
  // A name the link does not show ("Spell 3276") is news: that card opens.
  pointer("pointerover", link("/database/spells/3276"));
  await wait(SHOW_DELAY);
  expect(card()!.textContent).toBe("Linen Bandage");
});

test("a card is name-only when it has no icon, lines, evidence, missing note, taught item or foot", () => {
  const bare = { title: "Linen Bandage", quality: null, icon: null, lines: [], foot: null };
  expect(nameOnly(bare)).toBe(true);
  expect(nameOnly({ ...bare, quality: 1 })).toBe(true);
  for (const more of [{ icon: "x.webp" }, { lines: ["Heals 66"] }, { foot: "Found in game files" }, { missing: "No stats" },
    { evidence: { summary: "3 installs", lines: [] } }, { taught: { id: 1, title: "A", quality: null, color: null, lines: [], at: 0 } }])
    expect(nameOnly({ ...bare, ...more })).toBe(false);
});

test.each([["spells", "spell"], ["vendors", "vendor"]])("%s links use the shared request and visit cache", async (page, type) => {
  container.innerHTML = `<a href="/database/${page}/10">Shown name</a>`;
  const a = link(`/database/${page}/10`);
  const answer = held();
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  expect(card()).toBeNull();
  expect(fetcher).toHaveBeenCalledWith(`/card/${type}/10`);
  pointer("pointerout", a, "mouse", document.body);
  pointer("pointerover", a);
  await wait(SHOW_DELAY);
  await answer({ ...THUNDERFURY, type, id: 10, title: "Loaded name" });
  expect(card()!.textContent).toContain("Loaded name");
  pointer("pointerout", a, "mouse", document.body);
  await wait(0);
  await act(async () => a.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
  await wait(SHOW_DELAY);
  expect(card()!.textContent).toContain("Loaded name");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

// Every page built on the game files' lists: the link's path, with or without its name slug, and the card it asks for.
test.each([
  ["/database/achievements/627-explore-dun-morogh", "achievement/627"],
  ["/database/factions/21-booty-bay", "faction/21"],
  ["/database/titles/144-bloodsail-admiral", "title/144"],
  ["/database/quest-chains/5963-to-have-loved-and-lost", "chain/5963"],
  ["/database/zones/1426-dun-morogh", "zone/1426"],
  ["/database/instances/36-the-deadmines", "instance/36"],
  ["/database/item-sets/1", "item-set/1"],
  ["/database/mounts/6-brown-horse", "mount/6"],
  ["/database/pets/39", "pet/39"],
  ["/database/currencies/1792-honor-points", "currency/1792"],
  ["/database/holidays/62-fireworks-spectacular", "holiday/62"],
  ["/database/pet-families/1-wolf", "family/1"],
  ["/database/bosses/2732-oggleflint", "boss/2732"],
])("a link to %s asks for its card", async (href, key) => {
  container.innerHTML = `<a href="${href}">Shown name</a>`;
  pointer("pointerover", link(href));
  await wait(SHOW_DELAY);
  expect(fetcher).toHaveBeenCalledWith(`/card/${key}`);
});

// The armory's Blizzard API pages never get a database card: their data stays out of /database cards.
test.each(["/database/items/19019-thunderfury", "/database/achievements", "/database/zones/1426-dun-morogh/coverage", "/database/item-sets/1-x", "/database/achievements/0-zero", "/armory/eu/realm/character", "/armory/guilds/eu/realm/guild", "/classes/warrior"])(
  "a link to %s is not an entity page with a card", async (href) => {
    container.innerHTML = `<a href="${href}">Not a card</a>`;
    pointer("pointerover", link(href));
    await wait(SHOW_DELAY);
    expect(fetcher).not.toHaveBeenCalled();
  },
);
