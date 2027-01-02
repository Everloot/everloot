import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import GoldLedgerPage from "./page";

const { getUser, listLinks, ownCharacterFacts, loadCorpus, loadSharedFacts } = vi.hoisted(() => ({
  getUser: vi.fn(), listLinks: vi.fn(), ownCharacterFacts: vi.fn(), loadCorpus: vi.fn(), loadSharedFacts: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ getUser }));
vi.mock("@/lib/character-links-store", () => ({ listLinks }));
vi.mock("@/lib/private-sync", () => ({ privateSyncOn: () => true }));
vi.mock("@/lib/private-sync-store", () => ({ ownCharacterFacts }));
vi.mock("@/lib/upload-store", async (actual) => ({ ...(await actual<typeof import("@/lib/upload-store")>()), uploadStore: { loadCorpus } }));
vi.mock("@/lib/shared-facts-store", async (actual) => ({ ...(await actual<typeof import("@/lib/shared-facts-store")>()), loadSharedFacts }));
vi.mock("./LocalLedger", () => ({ default: () => <div>Browser file reader</div> }));

const render = async (search: Record<string, string> = {}) => renderToStaticMarkup(
  await GoldLedgerPage({ searchParams: Promise.resolve(search) }),
);

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue(null);
  listLinks.mockResolvedValue([]);
  loadSharedFacts.mockResolvedValue({ dataAsOf: null, authority: "", collection: { catalog: [], owned: [] }, gold: { snapshots: [], events: [] } });
});

test("guests can sign in or open a local file without fetching either ledger", async () => {
  const html = await render();
  expect(html).toContain("Sign in to see your gold");
  expect(html).toContain("Open a local ledger file");
  expect(listLinks).not.toHaveBeenCalled();
  expect(ownCharacterFacts).not.toHaveBeenCalled();
  expect(loadCorpus).not.toHaveBeenCalled();
  expect(loadSharedFacts).not.toHaveBeenCalled();
});

test("the linked ledger reads consented gold for the signed-in account and reports sync coverage", async () => {
  getUser.mockResolvedValue({ id: "my-account" });
  listLinks.mockResolvedValue([
    { id: "ready", name: "Bramble", realm: "Forever", status: "linked" },
    { id: "waiting", name: "Tansy", realm: "Forever", status: "linked" },
    { id: "disabled", name: "Thistle", realm: "Forever", status: "linked" },
    { id: "frozen", name: "Aster", realm: "Forever", status: "frozen" },
  ]);
  const capturedAt = "2026-12-04T11:00:00.000Z";
  ownCharacterFacts.mockImplementation(async (_user, id) => [{ category: "gold", consented: id !== "disabled", fact:
    id === "waiting" ? null : { capturedAt, data: { stats: { "328": 0, "334": id === "disabled" ? 999_990_000 : 830_000 } } },
  }]);
  const html = await render();
  expect(listLinks).toHaveBeenCalledWith("my-account");
  expect(ownCharacterFacts.mock.calls).toEqual([["my-account", "ready"], ["my-account", "waiting"], ["my-account", "disabled"]]);
  expect(html).toContain("1 of 4 linked characters with gold data");
  expect(html).toContain("Bramble");
  expect(html).toContain(`dateTime="${capturedAt}"`);
  expect(html).toContain("Waiting for Desktop sync");
  expect(html).toContain("Gold sync off");
  expect(html).toContain("Link frozen");
  expect(html).not.toContain("99,999");
  expect(loadCorpus).not.toHaveBeenCalled();
  expect(loadSharedFacts).not.toHaveBeenCalled();
});

test("lifetime earnings add across characters while peak gold belongs to one character", async () => {
  getUser.mockResolvedValue({ id: "my-account" });
  listLinks.mockResolvedValue([
    { id: "first", name: "Bramble", realm: "Forever", status: "linked" },
    { id: "second", name: "Thistle", realm: "Forever", status: "linked" },
  ]);
  ownCharacterFacts.mockImplementation(async (_user, id) => [{ category: "gold", consented: true, fact: {
    capturedAt: "2026-12-04T11:00:00.000Z", data: { stats: id === "first" ? { "328": 120_000, "334": 90_000 } : { "328": 100_000, "334": 70_000 } },
  } }]);
  const html = await render();
  expect(html).toMatch(/Total gold acquired<\/dt><dd[^>]*>[\s\S]*?22 gold/);
  expect(html).toMatch(/Most gold ever held by one character<\/dt><dd[^>]*>[\s\S]*?9 gold/);
  expect(html).not.toContain("16 gold");
});

test("a shared ledger bookmark still loads its public lookup directly", async () => {
  const html = await render({ character: "Bramble", realm: "Forever" });
  expect(html).toContain("Look up a published ledger");
  expect(html).toContain('value="Bramble"');
  expect(loadSharedFacts).toHaveBeenCalledOnce();
  expect(loadCorpus).not.toHaveBeenCalled();
  expect(ownCharacterFacts).not.toHaveBeenCalled();
});
