"use client";

import { useEffect, useRef, useState } from "react";
import { SEGMENTS, segment } from "@/components/ui/Segmented";
import { BLIZZARD_HOUSES, houseLabel, type BlizzardMarket } from "@/lib/blizzard-houses";

const REGIONS = ["us", "eu"] as const;

/**
 * Region and auction house. A choice made with a mouse or a finger opens that market at once. One made from the keyboard
 * (arrow keys walk through a closed list, so each step is a choice) waits for the button, which also serves a visitor
 * without JavaScript. With no market in the address nothing is chosen for the player.
 */
export function MarketPicker({ action, market }: { action: string; market: BlizzardMarket | null }) {
  const form = useRef<HTMLFormElement>(null);
  const byPointer = useRef(false);
  const [asked, setAsked] = useState(!market);
  const region = market?.region, house = market?.house;
  useEffect(() => {
    // The form as the server sent it: a choice made before this code ran, or kept by the browser, still needs its button.
    const settle = () => {
      const now = new FormData(form.current!);
      setAsked(!region || now.get("region") !== region || now.get("house") !== String(house));
    };
    settle();
    // Back from the next market, the page can return with the choice that left it: show the market it holds again.
    const back = (event: PageTransitionEvent) => { if (event.persisted) { form.current!.reset(); settle(); } };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, [region, house]);
  const submit = (hidden: boolean) => <button type="submit" className="btn" data-market-submit={hidden ? "noscript" : ""}>Show prices</button>;
  return (
    <form
      ref={form}
      method="get"
      action={action}
      autoComplete="off"
      data-market-picker
      className="flex flex-wrap items-end gap-3"
      onPointerDown={() => { byPointer.current = true; }}
      onKeyDown={() => { byPointer.current = false; }}
      onChange={(event) => {
        if (byPointer.current && event.currentTarget.checkValidity()) event.currentTarget.requestSubmit();
        else setAsked(true);
      }}
    >
      <fieldset className="min-w-0">
        <legend className="mb-1 text-meta text-fg-2">Region</legend>
        <div className={`inline-flex ${SEGMENTS}`}>
          {REGIONS.map((value) => (
            <label key={value} className="relative flex cursor-pointer border-l border-l-edge first:border-l-0">
              <input type="radio" name="region" value={value} required defaultChecked={region === value} className="peer absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0" />
              <span className={`${segment(false)} min-w-11 peer-checked:border-b-accent peer-checked:bg-accent/[0.14] peer-checked:text-fg peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-accent`}>{value.toUpperCase()}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="min-w-40 flex-1 text-meta text-fg-2 sm:flex-none">
        <span className="mb-1 block">Auction house</span>
        <select name="house" required defaultValue={house ?? ""} className="ctl w-full bg-panel sm:w-56">
          {!market && <option value="">Choose a house</option>}
          {[...BLIZZARD_HOUSES.keys()].map((id) => <option key={id} value={id}>{houseLabel(id, "")}</option>)}
        </select>
      </label>
      {asked ? submit(false) : <noscript>{submit(true)}</noscript>}
    </form>
  );
}
