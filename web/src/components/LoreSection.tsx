import Link from "@/components/Link";
import EdgeDegraded from "@/components/EdgeDegraded";
import { Card, SectionHeading } from "@/components/ui";
import { loreSlug, UNAVAILABLE, type LoreMatch, type Unavailable } from "@/lib/lore";

/**
 * What a sentence says the place is: "is a level 80 raid dungeon", "was a level-60 40-player raid". The place words must
 * end the phrase, so "a level 55 raid entrance quest" and any other thing named after a raid does not count.
 */
const PLACE_LEVEL = /\b(?:is|was)\s+an?\s+level[ -](\d+)\s+(?:\d+[ -](?:man|player)\s+)?(?:(?:raid|dungeon|instance)(?:\s+|(?=[.,;:()]|$)))+(?=[.,;:()]|$|(?:in|inside|within|at|on|near|under|beneath|below|for|from|of|with|that|which|where|and|located|found|set|added|introduced|designed)\b)/gi;

/**
 * The "Lore" block of an entity page: the first paragraph of the matching archive page and a link to it.
 * Nothing shown when there is no match or the archive cannot be opened (the page is about collected data). When the
 * archive or the names cannot be read the page is marked degraded (components/EdgeDegraded.tsx), so the edge keeps it
 * a minute, not as long as a page that answered, and the link comes back once they can.
 */
export default function LoreSection({ match, intro = true, level }: { match: LoreMatch | null | Unavailable; intro?: boolean; level?: number }) {
  if (match === UNAVAILABLE) return <EdgeDegraded when />;
  if (match === null) return null;
  // `level`: what it is in Forever, by a source the page names. An intro calling the place itself a raid or dungeon of
  // another level is about another version. Other levels in it (a quest's, a player's) say nothing about the place.
  const other = level !== undefined && [...match.intro.matchAll(PLACE_LEVEL)].some((m) => Number(m[1]) !== level);
  // `intro={false}`: the page already shows the paragraph (a quest's About fact), so only its source and link remain.
  return (
    <section aria-labelledby="lore">
      <SectionHeading id="lore" size="data">Lore</SectionHeading>
      <Card>
        {intro && other && <p className="mb-3 text-cell text-fg-2">This text describes another version of the game. In WoW: Forever it is level {level}.</p>}
        {intro && <p className="text-cell text-fg">{match.intro}</p>}
        <p className={`${intro ? "mt-3 " : ""}text-meta text-muted`}>
          From the Warcraft Wiki archive of 2023, which predates WoW: Forever.{" "}
          <Link href={`/lore/${loreSlug(match)}`} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">Read {match.name} in the lore archive</Link>
        </p>
      </Card>
    </section>
  );
}
