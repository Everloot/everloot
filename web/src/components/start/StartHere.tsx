import Link from "@/components/Link";
import { Card, SectionHeading } from "@/components/ui";
import { armoryOn } from "@/lib/armory";
import { playerPagesOn } from "@/lib/player-pages";
import { startTiles } from "@/lib/start-here";
import { ClassSelect, ClassStartLink, StartClassProvider } from "./StartClass";
import GameIcon from "@/components/game/GameIcon";

/**
 * Server-rendered jobs, without request-time reads or speculative route prefetches. `limit` keeps the first
 * jobs only: the landing page shows one row of five under its live panels.
 */
export default function StartHere({ compact = false, limit, icons }: {
  compact?: boolean; limit?: number; icons?: Readonly<Record<string, string | null | undefined>>;
} = {}) {
  return (
    <section aria-labelledby="start-here">
      <SectionHeading id="start-here">Start here</SectionHeading>
      <StartClassProvider>
        <ClassSelect />
        <ul className={compact ? "grid gap-3 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-5"}>
          {startTiles(armoryOn(), playerPagesOn()).slice(0, limit).map((tile) => (
            <li key={tile.key} className="min-w-0">
              <Card padding="none" className={`h-full p-4${icons ? " flex items-start gap-3" : ""}`}>
                {icons?.[tile.key] && <GameIcon src={icons[tile.key]!} size={40} rounded="control" />}
                <div className="min-w-0">
                  <p className="font-semibold">
                    {tile.key === "talents" || tile.key === "class"
                      ? <ClassStartLink tile={tile}>{tile.label}</ClassStartLink>
                      : <Link href={tile.href} prefetch={false} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">{tile.label}</Link>}
                  </p>
                  <p className="mt-1 text-sm text-muted">{tile.note}</p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </StartClassProvider>
    </section>
  );
}
