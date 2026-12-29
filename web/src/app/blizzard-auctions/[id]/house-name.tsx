import { BLIZZARD_HOUSES, houseLabel } from "@/lib/blizzard-houses";

const TONE: Record<string, string | undefined> = { alliance: "text-faction-alliance", horde: "text-faction-horde" };

/** "PvP, Alliance" with the faction in its own colour; a house we do not know keeps Blizzard's name. */
export function HouseName({ id, name = "" }: { id: number; name?: string }) {
  const label = houseLabel(id, name), house = BLIZZARD_HOUSES.get(id);
  const tone = house && TONE[house.faction];
  if (!tone) return label;
  const cut = label.indexOf(", ") + 2;
  return <>{label.slice(0, cut)}<span className={tone}>{label.slice(cut)}</span></>;
}
