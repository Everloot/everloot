"use client";

import Link from "@/components/Link";
import { track } from "@/lib/analytics/track";
import { useWide } from "@/lib/use-wide";
import { SuggestField } from "./ui/SearchBar";

/** The ways in, each to the page that answers it: players and guilds while their pages are on, then the lists and the chat. */
const PLAYERS = { label: "Find a player", href: "/players" };
const GUILDS = { label: "Find a guild", href: "/rankings#guilds" };
const EXAMPLES = [
  { label: "Look up an item", href: "/database/items" },
  { label: "Find a quest", href: "/database/quests" },
  { label: "Ask the AI", href: "/chat" },
];

/**
 * The home hero's one search box: the header's field (the same suggestions and the same /search results), larger, with
 * example chips under it. A GET form, so it works without JavaScript. The page says whether there are player and guild
 * pages to find; a kind without them is not named.
 */
export default function HomeSearch({ players, guilds }: { players: boolean; guilds: boolean }) {
  const wide = useWide();
  const kinds = [players && "player", guilds && "guild", "item"].filter(Boolean).join(", ");
  const words = `${kinds} or quest`;
  return (
    <div className="w-full max-w-xl">
      <form action="/search" method="get" role="search" aria-label="Search Everloot" onSubmit={() => track("search", { surface: "home" })} className="relative flex gap-2">
        <SuggestField
          id="home-search"
          label="Search Everloot"
          // A phone's field has no room for the first words.
          placeholder={wide ? `Search ${players || guilds ? "a" : "an"} ${words}` : words[0].toUpperCase() + words.slice(1)}
          // The suggestions are as wide as the field and its button together.
          listFillsForm
          className="min-h-11 w-full min-w-0 rounded-full border border-edge bg-canvas/80 px-3 text-base text-fg sm:px-4 placeholder:text-muted focus:border-accent focus:outline-none"
        />
        <button type="submit" className="btn btn-primary min-h-11 shrink-0 px-4 sm:px-5">Search</button>
      </form>
      <ul aria-label="Examples" className="mt-3 flex flex-wrap gap-2">
        {[...(players ? [PLAYERS] : []), ...(guilds ? [GUILDS] : []), ...EXAMPLES].map((e) => (
          <li key={e.href}>
            <Link href={e.href} className="inline-flex min-h-11 items-center rounded-full border border-line bg-canvas/80 px-4 text-sm text-fg-2 hover:border-accent hover:text-fg">{e.label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
