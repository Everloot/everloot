import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCorpus: vi.fn(), loadCorpusMark: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus, loadCorpusMark: store.loadCorpusMark },
}));
const kb = vi.hoisted(() => ({ guildFactsFromRecords: vi.fn() }));
vi.mock("@kb/guild-board", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kb/guild-board")>()),
  guildFactsFromRecords: kb.guildFactsFromRecords,
}));
const guilds = vi.hoisted(() => ({ officerBoardState: vi.fn() }));
vi.mock("@/lib/guilds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/guilds")>()),
  officerBoardState: guilds.officerBoardState,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, usePathname: () => "/tools/guild-board" }));

import GuildBoardPage from "./page";
import { EMPTY_GUILD_FACTS } from "@kb/guild-board";

const page = async (search: Record<string, string> = {}) =>
  renderToStaticMarkup(await GuildBoardPage({ searchParams: Promise.resolve(search) }));

beforeEach(() => {
  store.loadCorpus.mockReset();
  store.loadCorpusMark.mockReset().mockResolvedValue({ dataAsOf: "2026-10-27T00:00:00.000Z", unreachable: false });
  kb.guildFactsFromRecords.mockReset().mockReturnValue(EMPTY_GUILD_FACTS);
  guilds.officerBoardState.mockReset().mockResolvedValue("shown");
});

test("with no guild and realm the page reads only the snapshot mark, never the corpus or guild facts", async () => {
  const html = await page();
  expect(html).toContain("Name a guild.");
  expect(html).toContain("Data as of");
  // The pending empty-state needs guild facts, which this view no longer reads.
  expect(html).not.toContain("No guild board yet");
  expect(store.loadCorpusMark).toHaveBeenCalledTimes(1);
  expect(store.loadCorpus).not.toHaveBeenCalled();
  expect(kb.guildFactsFromRecords).not.toHaveBeenCalled();
  expect(guilds.officerBoardState).not.toHaveBeenCalled();
});

test("a guild without a realm asks for the realm from the light mark too", async () => {
  const html = await page({ guild: "Olympus" });
  expect(html).toContain("Name a realm.");
  expect(html).not.toContain("No guild board yet");
  expect(store.loadCorpus).not.toHaveBeenCalled();
  expect(kb.guildFactsFromRecords).not.toHaveBeenCalled();
  expect(guilds.officerBoardState).not.toHaveBeenCalled();
});

test("an unreachable mark keeps the short header notice while the form still asks for a guild", async () => {
  store.loadCorpusMark.mockResolvedValue({ dataAsOf: null, unreachable: true });
  const html = await page();
  expect(html).toContain("Storage unreachable");
  expect(html).toContain("Name a guild.");
  expect(store.loadCorpus).not.toHaveBeenCalled();
  expect(guilds.officerBoardState).not.toHaveBeenCalled();
});

test("with both guild and realm set the board still reads the corpus and guild facts", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-27T00:00:00.000Z" });
  const html = await page({ guild: "Olympus", realm: "Forever" });
  expect(store.loadCorpus).toHaveBeenCalledTimes(1);
  expect(kb.guildFactsFromRecords).toHaveBeenCalledTimes(1);
  expect(guilds.officerBoardState).toHaveBeenCalledTimes(1);
  expect(store.loadCorpusMark).not.toHaveBeenCalled();
  // No officer uploads yet, so the board's pending empty-state is unchanged for the filtered view.
  expect(html).toContain("No guild board yet");
});

test("the page's button opens the guild search, and is left out while the rankings show no guild section", async () => {
  try {
    for (const name of ["EVERLOOT_GUILDS", "EVERLOOT_ARMORY"]) {
      vi.stubEnv("EVERLOOT_GUILDS", "");
      vi.stubEnv("EVERLOOT_ARMORY", "");
      expect(await page()).not.toContain("Find a guild");
      vi.stubEnv(name, "1");
      const html = await page();
      expect(html, name).toContain('<a href="/rankings#guilds" class="btn">Find a guild</a>');
      expect(html).not.toContain("olympus");
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
