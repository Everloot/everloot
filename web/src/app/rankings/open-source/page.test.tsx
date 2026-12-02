import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import Rankings from "./page";

const loadBoard = vi.hoisted(() => vi.fn());
vi.mock("@/lib/open-source-store", () => ({
  availableSeasons: async () => ["2026-12", "2026-11"],
  loadOpenSourceBoard: loadBoard,
  openSourceOn: () => true,
  validSeason: (value: string | undefined) => value,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

test("a season and contributor search keeps the contributor's original rank and links to their player profile", async () => {
  loadBoard.mockResolvedValue({
    state: "ready", computedAt: "2026-12-01T18:00:00Z", recent: [],
    rows: [
      { place: 1, login: "leader", credit: null, xp: 120, level: 2, streak: 1, badges: [] },
      { place: 2, login: "contributor", credit: { handle: "sample-player", character_name: "Mossmere", character_realm: "Forever Pioneer" }, xp: 110, level: 2, streak: 1, badges: ["First Merge"] },
    ],
  });
  const html = renderToStaticMarkup(await Rankings({ searchParams: Promise.resolve({ season: "2026-11", q: "moss" }) }));
  expect(html).toContain('href="/u/sample-player"');
  expect(html).toContain("First Merge");
  expect(html).toContain("#2");
  expect(html).not.toContain(">leader<");
  expect(loadBoard).toHaveBeenCalledWith("polestar", "2026-11", false);
});

test("bot division selects the separate board and reports an empty season", async () => {
  loadBoard.mockResolvedValue({ state: "ready", computedAt: "2026-12-01T18:00:00Z", recent: [], rows: [] });
  const html = renderToStaticMarkup(await Rankings({ searchParams: Promise.resolve({ division: "bots" }) }));
  expect(html).toContain("No bot activity in this season.");
  expect(loadBoard).toHaveBeenCalledWith("polestar", "2026-12", true);
});
