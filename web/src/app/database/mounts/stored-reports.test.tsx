import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// The site's setup: a cloud store. The mount pages must answer from the stored file and never read the upload store
// (#2194), whatever state that file is in.
const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus, loadCompletion: async () => ({ state: null, dataAsOf: null }) },
}));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()), loadSiteAssets: async () => null, loadSpellNames: async () => null,
}));
// The item names come from the stored item view, as on the item lists, not from the aggregates or the uploads.
const names = vi.hoisted(() => ({ agreed: new Map<number, string>(), dropped: new Set<number>(), missing: false }));
vi.mock("@/lib/item-view-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/item-view-store")>()), loadItemView: async () => names.missing ? null : names }));
vi.mock("@/lib/shown-item-names", () => ({ loadShownNames: async () => { throw new Error("a mount page read the aggregates"); } }));
const shared = vi.hoisted(() => ({ shareImage: vi.fn((_card: { facts: unknown[] } | null) => new Response(null)) }));
vi.mock("../share-image", async (importOriginal) => ({ ...(await importOriginal<typeof import("../share-image")>()), shareImage: shared.shareImage }));

import { AGREED_MOUNTS_KEY, AGREED_MOUNTS_REVISION, forgetStoredAgreedMounts } from "@/lib/agreed-mounts-store";
import { mountEntries, mountHref } from "@/lib/collectibles";
import CollectionsPage from "@/app/tools/collections/page";
import { spellUses } from "@/lib/spell-card";
import MountListPage from "./page";
import MountPage, { generateMetadata } from "./[id]/page";
import Image from "./[id]/opengraph-image";

const at = "2026-12-20T10:00:00Z";
const html = async (el: Promise<ReactNode>) => renderToStaticMarkup(await el);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const search = (q: Record<string, string> = {}) => ({ searchParams: Promise.resolve(q) });
let body: string | undefined;
const stored = (spellIds: number[]) => { body = JSON.stringify({ version: 1, revision: AGREED_MOUNTS_REVISION, dataAsOf: at, spellIds }); };

beforeEach(() => {
  forgetStoredAgreedMounts();
  body = undefined;
  names.missing = false;
  names.agreed.clear();
  store.loadCorpus.mockReset().mockRejectedValue(new Error("a mount page read the upload store"));
  for (const name of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) vi.stubEnv(name, "synthetic");
  vi.stubGlobal("fetch", async (input: Request) => new URL(input.url).pathname === `/synthetic/${AGREED_MOUNTS_KEY}` && body !== undefined
    ? new Response(body) : new Response("missing", { status: 404 }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const REPORTED = ["6-brown-horse", "7-gray-wolf", "62-icy-blue-mechanostrider", "69-rivendare-s-deathcharger"];

test.each(REPORTED)("%s opens from the stored file, with its label, description and share picture", async (id) => {
  const mount = mountEntries()!.find((m) => m.id === parseInt(id, 10))!;
  stored([mount.spellId]);
  expect(await html(MountPage(params(id)))).toContain("3 of 3 installs agree");
  expect((await generateMetadata(params(id))).description).toContain("as three installs reported it");
  await Image(params(id));
  expect(shared.shareImage.mock.lastCall![0]!.facts).toContain("3 of 3 installs agree");
  forgetStoredAgreedMounts();
  stored([]);
  const none = await html(MountPage(params(id)));
  expect(none).toContain("None yet");
  expect(none).toMatch(/unconfirmed/i);
  expect(none).toContain("No player has reported it in a mount collection yet.");
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("every mount in the files opens, confirmed exactly when the file lists its spell", async () => {
  const mounts = mountEntries()!;
  const listed = new Set(mounts.filter((_, i) => i % 3 === 0).map((m) => m.spellId));
  stored([...listed]);
  for (const m of mounts) {
    const out = await html(MountPage(params(mountHref(m.id, m.name).split("/").at(-1)!)));
    expect(out.includes("3 of 3 installs agree"), m.name).toBe(listed.has(m.spellId));
  }
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("the list and the collections tool answer from the same file and its date", async () => {
  stored([458]);
  expect(await html(MountListPage(search({ q: "brown horse" })))).toMatch(/Brown Horse[\s\S]*Confirmed/);
  const tool = await html(CollectionsPage(search({ view: "mounts" })));
  expect(tool).toMatch(/Reported by players<\/dt><dd[^>]*>1</);
  expect(tool).toContain("Data as of");
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test.each([["no file yet", undefined], ["a broken file", "{"]])("with %s the pages open and say the reports could not be read, not unconfirmed or zero", async (_, text) => {
  body = text;
  const out = await html(MountPage(params("6-brown-horse")));
  expect(out).toContain("Player reports could not be read just now.");
  expect(out).not.toMatch(/unconfirmed|None yet/i);
  await Image(params("6-brown-horse"));
  expect(shared.shareImage.mock.lastCall![0]!.facts).toContain("Found in game files");
  const list = await html(MountListPage(search({ q: "brown horse" })));
  expect(list).toMatch(/Brown Horse[\s\S]*Unrecorded/);
  expect(list).toContain("Player reports could not be read just now.");
  expect(list).not.toMatch(/unconfirmed/i);
  const tool = await html(CollectionsPage(search({ view: "mounts" })));
  expect(tool).toContain("Player reports could not be read just now.");
  expect(tool).toMatch(/Reported by players<\/dt><dd[^>]*>unrecorded</);
  expect(tool).not.toMatch(/unconfirmed/i);
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("a mount with a casting item opens with the item view and the aggregates both missing", async () => {
  const itemOf = (spell: number) => spellUses(spell).items.find((u) => u.trigger === 0)?.item;
  const mount = mountEntries()!.find((m) => itemOf(m.spellId))!;
  const id = mountHref(mount.id, mount.name).split("/").at(-1)!;
  stored([mount.spellId]);
  names.agreed.set(itemOf(mount.spellId)!, "Reported Reins");
  expect(await html(MountPage(params(id)))).toContain("Reported Reins");
  names.missing = true;
  const out = await html(MountPage(params(id)));
  expect(out).toContain("3 of 3 installs agree");
  expect(out).toContain("Could not be read just now");
  expect(out).not.toContain("Reported Reins");
  expect(store.loadCorpus).not.toHaveBeenCalled();
});

test("a file of an earlier revision is unread, not an answer that nobody reported it", async () => {
  body = JSON.stringify({ version: 1, revision: "mounts-0", dataAsOf: at, spellIds: [] });
  const out = await html(MountPage(params("6-brown-horse")));
  expect(out).toContain("Player reports could not be read just now.");
  expect(out).not.toMatch(/unconfirmed|None yet/i);
});
