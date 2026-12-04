import { BANNER_MAP, loadingArt, loadSiteAssets } from "@/lib/game-assets";
import { GuildBannerPreset } from "@/lib/guild-profile";

export default async function GuildBannerArt({ preset }: { preset: unknown }) {
  const selected = GuildBannerPreset.safeParse(preset);
  if (!selected.success || selected.data === "guild-colors") return null;
  const assets = await loadSiteAssets().catch(() => null);
  const art = loadingArt(assets, selected.data === "molten-core" ? BANNER_MAP.raid : BANNER_MAP.lore);
  if (!art) return null;
  return <figure>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={art.url} srcSet={art.small ? `${art.small.url} ${art.small.width}w, ${art.url} ${art.width}w` : undefined}
      sizes="100vw" alt="" decoding="async" className="h-20 w-full object-cover sm:h-28" />
    <figcaption className="px-3 pt-1 text-meta text-muted">Loading art © Blizzard Entertainment</figcaption>
  </figure>;
}
