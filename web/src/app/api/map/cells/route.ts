import { NextResponse } from "next/server";
import { loadMapCells } from "@/lib/map-cells-store";
import { CONTINENTS, continentCells } from "@/lib/world-map";

export const dynamic = "force-dynamic";

// The cells change when the stored-views job rewrites them; the CDN answers repeat requests in between.
const CACHE = { "CDN-Cache-Control": "public, max-age=300", "Cache-Control": "public, max-age=0, s-maxage=300", "X-Robots-Tag": "noindex" };
const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/**
 * GET /api/map/cells?continent=<0|1>[&spoilers=1] — where the mobs and the gathering spots are on a continent
 * (lib/map-cells.ts): each zone cut into squares 2 percent of its map wide, each with its count of sightings once 3
 * sightings from 2 installs fell in it, the mobs by level band and the gathering spots by kind. The map fetches it
 * when a layer is chosen. Held-back zones' squares come only with `spoilers=1`. Install ids never leave the site: a
 * square carries counts and agreed names only.
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const continent = params.get("continent");
  const continentId = Number(continent);
  if (continent === null || !/^\d+$/.test(continent) || !CONTINENTS.some((c) => c.id === continentId)) {
    return NextResponse.json({ ok: false, error: "continent is 0 (Eastern Kingdoms) or 1 (Kalimdor)." }, { status: 400, headers: NO_STORE });
  }
  const spoilers = params.get("spoilers") === "1";
  const view = await loadMapCells();
  const body = { ok: true, continent: continentId, spoilers, dataAsOf: view.dataAsOf, stored: view.stored, unreachable: view.unreachable, ...continentCells(continentId, view.cells, spoilers) };
  // A degraded answer is not cached, so the next request tries storage again.
  return NextResponse.json(body, { headers: view.unreachable ? NO_STORE : CACHE });
}
