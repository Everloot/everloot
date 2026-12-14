import { describe, expect, test, vi } from "vitest";
import { LEVEL_BANDS } from "@kb/census";
import { BETTER_AUTH_COOKIES, LEGACY_COOKIE } from "../middleware";
import { classTokenOfId } from "./armory";
import {
  ARMORY_SESSION_COOKIES, ROSTER_CLASSES, ROSTER_LEVEL_IDS, armoryCachedPage, armoryCheckedAtLookup, armoryGuildKeyQuery, armoryHideRevisionLookup,
  hasSessionCookie, rosterHref, rosterView,
} from "./armory-cache-key";

describe("the roster view the guild page and its cache key share", () => {
  test("the level ids are the guild page's menu: at 60, below 60, then the census bands under 60", () => {
    const bands = [...LEVEL_BANDS].reverse().map((b) => b.id);
    expect(ROSTER_LEVEL_IDS).toEqual([bands[0], "below-60", ...bands.slice(1)]);
  });

  test("the class values are every class token a roster member can carry, in lower case", () => {
    const tokens = Array.from({ length: 40 }, (_, id) => classTokenOfId(id)).filter((t): t is string => t !== null);
    expect([...ROSTER_CLASSES].sort()).toEqual(tokens.map((t) => t.toLowerCase()).sort());
  });

  test("the default view is the bare address, and each link the page writes reads back as the same view", () => {
    const path = "/armory/us/guilds/star-watch";
    expect(rosterHref(path, rosterView({}))).toBe(path);
    for (const search of [{ class: "mage" }, { level: "below-60", active: "30d" }, { sort: "level" }, { sort: "name", dir: "desc", p: "4" }]) {
      const href = rosterHref(path, rosterView(search));
      const again = rosterView(Object.fromEntries(new URL(href, "https://everloot.app").searchParams));
      expect(again, href).toEqual(rosterView(search));
    }
  });

  test("a repeated name reads its first value, as Next's searchParams does for the page", () => {
    expect(armoryGuildKeyQuery(new URLSearchParams("class=mage&class=priest"))).toEqual([["class", "mage"]]);
    expect(rosterView({ class: ["mage", "priest"] }).cls).toBe("mage");
  });
});

test("only a guild or character page under a served region, with a slug the pages accept, is a cached page", () => {
  expect(armoryCachedPage("/armory/us/guilds/star-watch")).toEqual({ kind: "guild", region: "us", slug: "star-watch" });
  expect(armoryCachedPage("/armory/eu/ember-vale")).toEqual({ kind: "character", region: "eu", slug: "ember-vale" });
  expect(armoryCachedPage("/armory/eu/v%C3%A9lkara-duskmantle")).toEqual({ kind: "character", region: "eu", slug: "vélkara-duskmantle" });
  for (const path of ["/armory/kr/ember-vale", "/armory/us/Ember-Vale", "/armory/us/%E0%A4%A", "/armory/us/ember-vale/refresh", "/armory/us/ember-vale/headgear", "/armory/us/ember-vale/gear", "/armory/us/guilds/x/edit", "/armory/compare", "/armory/rankings/item-level"]) {
    expect(armoryCachedPage(path), path).toBeNull();
  }
});

test("the session cookies the guild page keeps are the ones middleware treats as a session", () => {
  expect([...ARMORY_SESSION_COOKIES].sort()).toEqual([...BETTER_AUTH_COOKIES, LEGACY_COOKIE].sort());
  expect(hasSessionCookie("cf_clearance=a; everloot.session_token=b")).toBe(true);
  expect(hasSessionCookie("__Secure-everloot.session_token=b")).toBe(true);
  expect(hasSessionCookie("everloot.session_token=")).toBe(false);
  expect(hasSessionCookie("xeverloot.session_token=b; cf_clearance=a")).toBe(false);
  expect(hasSessionCookie(null)).toBe(false);
});

describe("the character page's checked_at lookup", () => {
  const env = { SUPABASE_URL: "https://db.example/", SUPABASE_SERVICE_ROLE_KEY: "service" };
  const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  test("asks armory_character, which leaves out hidden characters, for its checked_at column only", async () => {
    const doFetch = answer([{ checked_at: "2026-12-07T10:00:00+00:00" }]);
    const lookup = armoryCheckedAtLookup(env, doFetch as unknown as typeof fetch)!;
    expect(await lookup("us", "ember-vale")).toBe("2026-12-07T10:00:00+00:00");
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://db.example/rest/v1/rpc/armory_character?select=checked_at");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ p_region: "us", p_slug: "ember-vale" });
  });

  test("no visible character is null; a storage error or a malformed answer throws", async () => {
    expect(await armoryCheckedAtLookup(env, answer([]) as unknown as typeof fetch)!("us", "x")).toBeNull();
    await expect(armoryCheckedAtLookup(env, answer({ message: "down" }, 503) as unknown as typeof fetch)!("us", "x")).rejects.toThrow();
    await expect(armoryCheckedAtLookup(env, answer([{ checked_at: 5 }]) as unknown as typeof fetch)!("us", "x")).rejects.toThrow();
    await expect(armoryCheckedAtLookup(env, answer({}) as unknown as typeof fetch)!("us", "x")).rejects.toThrow();
  });

  test("without storage configured there is no lookup, so character pages are never cached", () => {
    expect(armoryCheckedAtLookup({})).toBeUndefined();
    expect(armoryCheckedAtLookup({ SUPABASE_URL: "https://db.example" })).toBeUndefined();
  });
});

describe("the guild page's hide revision lookup", () => {
  const env = { SUPABASE_URL: "https://db.example/", SUPABASE_SERVICE_ROLE_KEY: "service" };
  const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  test("reads the guild-directory row of data_revisions, which every hide and unhide raises, with a short timeout", async () => {
    const doFetch = answer([{ revision: 42 }]);
    const lookup = armoryHideRevisionLookup(env, doFetch as unknown as typeof fetch)!;
    expect(await lookup()).toBe("42");
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://db.example/rest/v1/data_revisions?select=revision&scope=eq.guild-directory");
    expect(init.method ?? "GET").toBe("GET");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.cache).toBe("no-store");
    // A bigint sent as a string reads the same.
    expect(await armoryHideRevisionLookup(env, answer([{ revision: "42" }]) as unknown as typeof fetch)!()).toBe("42");
  });

  test("no row is null; a storage error or a malformed answer throws", async () => {
    expect(await armoryHideRevisionLookup(env, answer([]) as unknown as typeof fetch)!()).toBeNull();
    await expect(armoryHideRevisionLookup(env, answer({ message: "down" }, 503) as unknown as typeof fetch)!()).rejects.toThrow();
    await expect(armoryHideRevisionLookup(env, answer([{ revision: "x" }]) as unknown as typeof fetch)!()).rejects.toThrow();
    await expect(armoryHideRevisionLookup(env, answer([{}]) as unknown as typeof fetch)!()).rejects.toThrow();
    await expect(armoryHideRevisionLookup(env, answer({}) as unknown as typeof fetch)!()).rejects.toThrow();
  });

  test("without storage configured there is no lookup, so guild pages are never cached", () => {
    expect(armoryHideRevisionLookup({})).toBeUndefined();
    expect(armoryHideRevisionLookup({ SUPABASE_SERVICE_ROLE_KEY: "service" })).toBeUndefined();
  });
});
