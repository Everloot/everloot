import Link from "@/components/Link";
import { Card, SectionHeading } from "@/components/ui";
import type { SiteAssets } from "@/lib/game-assets";
import type { InstancePlace } from "@/lib/instances";
import { mapHref } from "@/lib/map-view";
import EntityMap from "../../EntityMap";
import { entityMapZones } from "../../entity-map";

export default function InstanceMaps({ assets, instanceId, title, places }: {
  assets: SiteAssets | null;
  instanceId: number;
  title: string;
  places: readonly (InstancePlace & { agreed: boolean })[];
}) {
  const floors = assets?.instanceMaps?.get(instanceId)?.filter(floor => !floor.heldBack) ?? [];
  const zones = entityMapZones(places.map(place => ({ ...place, kind: "entrance", label: title })), assets?.maps);
  return <div className="space-y-6">
    <section aria-labelledby="instance-interior">
      <SectionHeading id="instance-interior" size="data">Interior floors</SectionHeading>
      {floors.length === 0 ? <p className="text-cell text-fg-2">Interior floor map unavailable.</p>
        : <div className="grid max-w-4xl gap-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))]">
          {floors.map(floor => <Card key={floor.floorId} padding="none" as="section" aria-labelledby={`instance-floor-${floor.floorId}`}>
            <figure>
              <figcaption id={`instance-floor-${floor.floorId}`} className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3 text-cell font-semibold">
                {floor.name}
                <Link href={floor.url} aria-label={`Open full-size map of ${floor.name}`} className="text-meta font-normal text-fg underline decoration-edge underline-offset-4">Full size</Link>
              </figcaption>
              {/* This is original-sized game art from the asset host, so no image proxy or crop. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={floor.url} alt={`${title} interior map, ${floor.name}`} width={floor.width} height={floor.height}
                loading="lazy" decoding="async" className="block h-auto w-full border-t border-line bg-canvas" />
            </figure>
          </Card>)}
        </div>}
      {floors.length > 0 && <p className="mt-2 text-meta text-fg-2">Interior map art © Blizzard Entertainment · Game build {assets?.version}</p>}
    </section>
    {zones.length > 0 ? <EntityMap name={title} zones={zones} heading="Outdoor entrance map" />
      : places.length > 0 && <section aria-labelledby="instance-outdoor">
        <SectionHeading id="instance-outdoor" size="data">Outdoor entrance</SectionHeading>
        <ul className="space-y-1 text-cell">
          {places.map(place => <li key={`${place.mapId}-${place.x}-${place.y}`}>
            <Link href={mapHref(place)} className="text-fg underline decoration-edge underline-offset-4 hover:decoration-fg">{place.zoneName} · {place.x}, {place.y}</Link>
          </li>)}
        </ul>
      </section>}
  </div>;
}
