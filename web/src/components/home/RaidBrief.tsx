import Link from "@/components/Link";
import { Card } from "@/components/ui";
import { BannerArt } from "@/components/game/PageBanner";
import { BANNER_CAPTION } from "@/components/ui/Banner";
import { DATES } from "@/data/wow-forever-launch";
import { longDate } from "@/data/wow-forever";
import type { LoadingArt } from "@/lib/game-assets";
import { ONYXIA_RAID_LEVEL, ONYXIA_RAID_SIZE, onyxiaAttunementHref } from "@/lib/onyxia-attunement";

const OPENS_AT = `${DATES.raids}T23:00:00Z`;

export default function RaidBrief({ art }: { art: LoadingArt | null }) {
  const upcoming = Date.now() < Date.parse(OPENS_AT);
  return (
    <Card as="section" aria-labelledby="home-raid" padding="none">
      {art && <div className="relative aspect-[3/1] overflow-hidden border-b border-line bg-canvas">
        <BannerArt art={art} position="62% 37%" sizes="(min-width: 1024px) 23rem, (min-width: 640px) 50vw, 100vw" />
        <span className="absolute bottom-1 right-1 rounded-sm bg-canvas px-1 text-caption text-fg-2">{BANNER_CAPTION}</span>
      </div>}
      <div className="space-y-2 p-4">
        <h2 id="home-raid" className="text-lg font-semibold text-fg">Onyxia’s Lair</h2>
        {upcoming && <p className="text-sm text-fg-2">Opens <time dateTime={OPENS_AT}>{longDate(DATES.raids).replace(/, \d{4}$/, "")} at 3:00 p.m. PST</time></p>}
        <p className="text-meta text-muted">Level {ONYXIA_RAID_LEVEL} · {ONYXIA_RAID_SIZE} players · Drakefire Amulet required</p>
        <Link href={onyxiaAttunementHref()} className="btn btn-sm">Attunement guide</Link>
      </div>
    </Card>
  );
}
