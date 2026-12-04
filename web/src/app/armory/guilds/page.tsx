import { permanentRedirect } from "next/navigation";
import { guildSearchHref } from "@/lib/armory-guilds";

/** The guild directory moved to the guilds section of /rankings (308); a name search is carried over. */
export const dynamic = "force-dynamic";

export default async function Page(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<never> {
  const q = (await props.searchParams).q;
  permanentRedirect(guildSearchHref({ guild: Array.isArray(q) ? q[0] : q }));
}
