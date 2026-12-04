import { notFound, permanentRedirect } from "next/navigation";
import { armoryOn } from "@/lib/armory";
import { guildSearchHref } from "@/lib/armory-guilds";
import { guildsOn } from "@/lib/guilds";

/**
 * Guilds have one home: the guilds section of /rankings (docs/design/specs/2026-12-03-guilds-one-home.md). This old
 * address redirects there for good, carrying a name search over; the ladder and directory filters it read are gone.
 */
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function GuildsPage(props: { searchParams: Promise<Search> }): Promise<never> {
  if (!guildsOn() && !armoryOn()) notFound();
  const params = await props.searchParams;
  permanentRedirect(guildSearchHref({ guild: first(params.q)?.slice(0, 40) }));
}
