import { expect, test } from "vitest";
import { CHANGE_FILTERS } from "@everloot/protocol";
import { playerDirectoryQuery } from "./armory-directory";
import { CENSUS_CLASSES } from "@kb/census";
import { ROSTER_CLASSES } from "./armory-cache-key";
import { BROWSE_TYPES, loreBrowseKeyQuery, loreBrowsePath } from "./lore-cache-key";
import { CHANGE_SHOWS, changesHref, changesKeyQuery, changesQuery } from "./changes-cache-key";
import { playersKeyQuery } from "./people-cache-key";
import { RANKINGS, parseRankingQuery, rankingHref, type RankingWeek } from "./rankings";
import { rankingsKeyQuery, rankingsPath } from "./rankings-cache-key";

// The Worker's keys restate, without React or game data, what each page reads. These hold the two equal (#1833).

const record = (params: URLSearchParams) => Object.fromEntries([...new Set(params.keys())].map((k) => [k, params.getAll(k).length > 1 ? params.getAll(k) : params.get(k)!]));

test("the kept ranking addresses are the rankings the site has", () => {
  for (const def of RANKINGS) expect(rankingsPath(`/rankings/${def.slug}`), def.slug).toBe(true);
  expect(RANKINGS.map((d) => d.slug).sort()).toEqual(["classes", "factions", "races"]);
});

test("a ranking key names exactly the filters the page reads", () => {
  const weeks = [{ start: "2026-12-08" }, { start: "2026-12-15" }] as unknown as RankingWeek[];
  const classes = [...ROSTER_CLASSES, ...CENSUS_CLASSES.map((c) => c.token), "nope", ""];
  for (const def of RANKINGS) {
    for (const cls of classes) for (const faction of ["horde", "Alliance", "nope", ""]) for (const week of ["2026-12-08", "nope", ""]) {
      const params = new URLSearchParams({ class: cls, faction, week, zz: "1" });
      const expected = rankingHref(def.slug, parseRankingQuery(def, record(params), weeks));
      const pairs = rankingsKeyQuery(`/rankings/${def.slug}`, params);
      if (pairs === null || pairs === "invalid") throw new Error("a ranking view must be kept");
      const query = new URLSearchParams(pairs).toString();
      expect(`/rankings/${def.slug}${query ? `?${query}` : ""}`, params.toString()).toBe(expected);
    }
  }
});

test("the page reads the same directory from a key as from the address it was sent", () => {
  for (const sent of ["", "class=mage&min=20&max=60", "class=Mage&race=orc&faction=HORDE&region=EU&per=100&page=3", "class=nope&page=0&min=0&max=61&sort=nope", "page=2&page=5&sort=level&zz=1", "ruleset=1", "q=&guild="]) {
    const params = new URLSearchParams(sent);
    const pairs = playersKeyQuery("/players", params);
    if (pairs === null || pairs === "invalid") throw new Error("the directory must be kept");
    expect(playerDirectoryQuery(record(new URLSearchParams(pairs))), sent).toEqual(playerDirectoryQuery(record(params)));
    // Writing a key's own query again changes nothing.
    expect(playersKeyQuery("/players", new URLSearchParams(pairs)), sent).toEqual(pairs);
  }
});

test("every lore browse list is kept and no other lore address is", () => {
  for (const slug of Object.keys(BROWSE_TYPES)) expect(loreBrowsePath(`/lore/${slug}`), slug).toBe(true);
  for (const path of ["/lore", "/lore/", "/lore/browse/npcs", "/lore/12-some-page", "/lore/npcs/", "/lore/NPCS", "/lore/people"]) expect(loreBrowsePath(path), path).toBe(false);
});

test("a lore key keeps the letter a facet needs written out", () => {
  const key = (q: string) => loreBrowseKeyQuery("/lore/npcs", new URLSearchParams(q));
  expect(key("letter=a")).toEqual([]);
  expect(key("race=Orc")).toEqual([["race", "Orc"]]);
  expect(key("race=Orc&letter=a")).toEqual([["race", "Orc"], ["letter", "a"]]);
  expect(key("letter=zz")).toBe("invalid");
});

// #1920: /changes shares its parser with the Worker's key.

test("the feed's `show` values are the protocol's", () => {
  expect([...CHANGE_SHOWS]).toEqual([...CHANGE_FILTERS]);
});

test("a /changes key names exactly the view the page renders, and rendering it again changes nothing", () => {
  for (const show of ["", "posts", "nope"]) for (const game of ["", "retail", "forever"]) for (const sort of ["", "-date", "date", "title"]) for (const page of ["", "1", "2"]) for (const author of ["", " Kaivax "]) {
    const params = new URLSearchParams(Object.entries({ zz: "1", page, sort, author, game, show }).filter(([, v]) => v));
    const pairs = changesKeyQuery("/changes", params);
    if (pairs === null || pairs === "invalid") throw new Error(`a feed view must be kept: ${params}`);
    const key = new URLSearchParams(pairs);
    const view = changesQuery(record(params));
    expect(changesQuery(record(key)), params.toString()).toEqual(view);
    expect(changesHref(view!)).toBe(`/changes${pairs.length ? `?${key}` : ""}`);
  }
  expect(changesKeyQuery("/changes/some-post", new URLSearchParams())).toBeNull();
});

test("the feed's fixed options are read in any letter case, by the page and by the key; an author stays as written", () => {
  const key = (query: string) => changesKeyQuery("/changes", new URLSearchParams(query));
  for (const [mixed, plain] of [
    ["show=HOTFIXES", "show=hotfixes"], ["game=Retail&region=EU", "game=retail&region=eu"], ["sort=Title", "sort=title"], ["sort=-DATE&show=All", ""],
  ] as const) {
    expect(key(mixed), mixed).toEqual(key(plain));
    expect(changesQuery(record(new URLSearchParams(mixed))), mixed).toEqual(changesQuery(record(new URLSearchParams(plain))));
  }
  expect(changesQuery({ show: "HOTFIXES" })?.show).toBe("hotfixes");
  expect(key("author=Kaivax")).not.toEqual(key("author=kaivax"));
  expect(key("sort=NOPE")).toBe("invalid");
});
