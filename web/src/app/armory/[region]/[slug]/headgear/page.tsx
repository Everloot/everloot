import { permanentRedirect } from "next/navigation";
import { armoryGearPath, slugFromSegment } from "@/lib/armory";
import { first } from "../../../parts";

type Search = Record<string, string | string[] | undefined>;

// The Mage headgear view grew into the gear view for every class; old links open its head slot.
export default async function ArmoryHeadgearPage({ params, searchParams }: {
  params: Promise<{ region: string; slug: string }>;
  searchParams: Promise<Search>;
}) {
  const [{ region, slug }, search] = await Promise.all([params, searchParams]);
  const query = new URLSearchParams({ slot: "head" });
  for (const key of ["b", "q", "realm", "house"]) {
    const value = first(search[key]);
    if (value) query.set(key, value);
  }
  permanentRedirect(`${armoryGearPath(region, slugFromSegment(slug) ?? slug)}?${query}`);
}
