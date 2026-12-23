import type { ReactNode } from "react";
import JsonLd from "@/components/JsonLd";
import TrailNav from "@/components/TrailNav";
import { trailFor } from "@/lib/breadcrumbs";
import { breadcrumbJsonLd, type Crumb } from "@/lib/jsonld";

/**
 * The title row of a database list, the hub and search (density spec, 2026-10-20): the h1 at 28 px with one
 * 13 px meta line beside it, 12 px above the filter bar. `inDatabase` puts the way back to the database above
 * it ("Database / Mounts"), the same on every smaller list; elsewhere there is no visible breadcrumb, as the header
 * tab and the title say where the page is. `trail` gives search engines the BreadcrumbList, for pages the layout does not
 * already cover (lib/breadcrumbs.ts).
 */
export default function DataTitle({ title, meta, trail, aside, inDatabase }: { title: ReactNode; meta?: ReactNode; trail?: Crumb[]; aside?: ReactNode; inDatabase?: boolean }) {
  const page = trail?.[trail.length - 1];
  const emitJsonLd = trail && trail.length > 1 && page && !trailFor(page.path);
  return (
    <header data-page-header className="mb-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      {emitJsonLd && <JsonLd data={breadcrumbJsonLd(trail)} />}
      {inDatabase && <TrailNav links={[{ name: "Database", path: "/database" }]} current={typeof title === "string" ? title : undefined} />}
      <h1 className="min-w-0 text-title-sm text-fg [overflow-wrap:anywhere] sm:text-title">{title}</h1>
      {meta && <p className="text-meta text-muted">{meta}</p>}
      {/* The result strip ("3,845 items · 1–50 · ‹ 1 2 … 77 ›") shares the title's row, so the table starts higher. */}
      {aside && <div className="min-w-0 max-sm:w-full sm:ml-auto">{aside}</div>}
    </header>
  );
}
