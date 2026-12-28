import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { guildSearchHref } from "@/lib/armory-guilds";
import { guildsOn } from "@/lib/guilds";
import { decodeSlug } from "../parts";

// Rendered per request: every address here redirects to the guild search on /rankings.
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
type Props = { params: Promise<{ slug: string }>; searchParams?: Promise<Search> };

export function generateMetadata(): Metadata {
  return guildsOn() ? { robots: { index: false, follow: false } } : { title: "Guilds" };
}

export default async function GuildSlugPage(props: Props): Promise<never> {
  const slug = decodeSlug((await props.params).slug)?.toLowerCase();
  if (!guildsOn() || !slug) notFound();
  // The retired page about the Olympus guilds, not a realm: the search with the name filled in.
  if (slug === "olympus") permanentRedirect(guildSearchHref({ guild: "Olympus" }));
  // A realm's guild list is now the realm filter on the one guild search (docs/design/specs/2026-12-03-guilds-one-home.md),
  // its page included.
  const page = Number((await props.searchParams)?.page);
  permanentRedirect(guildSearchHref({ realm: slug, page: Number.isInteger(page) ? page : null }));
}
