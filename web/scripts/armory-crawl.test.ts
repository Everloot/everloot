import { readFileSync } from "node:fs";
import { beforeEach, expect, test, vi } from "vitest";
import { forgetPrivateReads, forgetSiteAssets, parseSiteManifest, PRIVATE_UNREACHABLE, type PrivateStore } from "@/lib/game-assets";
import { itemIndex, memoryStore, shard0, siteManifest } from "@/lib/game-assets.fixture";
import { runFileLevels } from "./armory-crawl";

const FOLDER = "wow_classic_beta-70450-84bea423";
const assets = parseSiteManifest(siteManifest, `https://assets.example.test/${FOLDER}`)!;
const files = { [`${FOLDER}/items.json`]: itemIndex, [`${FOLDER}/items/0.json`]: shard0 };
const manifest = () => vi.fn(async () => assets);

beforeEach(() => { forgetPrivateReads(); forgetSiteAssets(); });

test("gives each known item its level; one the files do not know, or give no level, is left out", async () => {
  const records = { ...shard0, "26": { ...shard0["9"], l: 0 } };
  const read = await runFileLevels(manifest(), memoryStore({ ...files, [`${FOLDER}/items/0.json`]: records }))([9, 26, 30, 4000]);
  expect(read.complete).toBe(true);
  expect([...read.levels]).toEqual([[9, shard0["9"].l]]);
});

test("reads each file at most once per run, however many characters ask and also after a failed read", async () => {
  const loadAssets = manifest(), store = memoryStore(files);
  const levels = runFileLevels(loadAssets, store);
  await Promise.all([levels([9]), levels([25]), levels([9, 25, 30])]);
  await levels([25]);
  expect(loadAssets).toHaveBeenCalledTimes(1);
  expect([...store.reads].sort()).toEqual([`${FOLDER}/items.json`, `${FOLDER}/items/0.json`]);

  forgetPrivateReads();
  const read = vi.fn(async (path: string) => (path.endsWith("items.json") ? itemIndex : PRIVATE_UNREACHABLE));
  const failing = runFileLevels(manifest(), { read } satisfies PrivateStore);
  for (let n = 0; n < 3; n++) expect(await failing([9])).toEqual({ levels: new Map(), complete: false });
  expect(read).toHaveBeenCalledTimes(2);
});

test("says so when the files cannot be read: no manifest, no key, no index or another build's index", async () => {
  const none = { levels: new Map(), complete: false };
  const noManifest = vi.fn(async () => null);
  const levels = runFileLevels(noManifest, memoryStore(files));
  expect(await levels([9])).toEqual(none);
  expect(await levels([9])).toEqual(none);
  expect(noManifest).toHaveBeenCalledTimes(1);
  expect(await runFileLevels(manifest(), null)([9])).toEqual(none);
  expect(await runFileLevels(manifest(), memoryStore({}))([9])).toEqual(none);
  expect(await runFileLevels(manifest(), memoryStore({ ...files, [`${FOLDER}/items.json`]: { ...itemIndex, build: { version: "9.9.9.1" } } }))([9])).toEqual(none);
});

test("the workflow takes the game files' names from where the deploy and the stored views take them, and adds no secret", () => {
  const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8");
  const names = (text: string) => new Set(text.match(/^ +(?:NEXT_PUBLIC_GAME_ASSETS_URL|GAME_DATA_\w+): \$\{\{ (?:secrets|vars)\.\w+ \}\}/gm)?.map((line) => line.trim()));
  const armory = names(workflow("armory.yml"));
  expect(armory.size).toBe(5);
  expect(armory).toEqual(names(workflow("stored-views.yml")));
  expect(armory).toEqual(names(workflow("deploy-worker.yml")));
});
