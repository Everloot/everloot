import { afterEach, describe, it, expect, vi } from "vitest";
import { armoryCrawl } from "./index.js";
it("rejects --budget without a value before reading credentials", async () => {
  await expect(
    armoryCrawl(
      new Map([
        ["region", "eu"],
        ["budget", ""],
      ]),
    ),
  ).rejects.toThrow("--budget requires a value");
});

describe("the rank snapshot", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  /** One stored character Blizzard says is unchanged: a run with one call and one saved row. */
  async function run(snapshot: () => Response, actions = "true") {
    vi.stubEnv("GITHUB_ACTIONS", actions);
    for (const key of ["BNET_CLIENT_ID", "BNET_CLIENT_SECRET", "SUPABASE_SERVICE_ROLE_KEY"]) vi.stubEnv(key, "test-key");
    vi.stubEnv("SUPABASE_URL", "https://db.example.test");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (new URL(url).origin !== "https://db.example.test")
        return url.includes("/token")
          ? Response.json({ access_token: "t", expires_in: 3600 })
          : new Response(null, { status: 304 });
      const name = url.split("/").at(-1)!;
      calls.push(name);
      if (name === "armory_snapshot_ranks") return snapshot();
      if (name === "armory_take")
        return Response.json(
          JSON.parse(String(init?.body)).p_kind === "guild" ? [{ slug: "copper-owls", tries: 0, stored: true }] : [],
        );
      if (name === "armory_guild") return Response.json([{ last_modified: "Mon, 01 Jan 2024 00:00:00 GMT" }]);
      return Response.json(0);
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await armoryCrawl(new Map([["region", "eu"]]));
    return { calls, lines: log.mock.calls.map(([line]) => String(line)) };
  }

  it("shows a failure on the run, after the rows are saved, and does not fail the job", async () => {
    const { calls, lines } = await run(() => Response.json({ message: "private data" }, { status: 400 }));
    expect(calls.indexOf("armory_touch")).toBeGreaterThan(-1);
    expect(calls.indexOf("armory_touch")).toBeLessThan(calls.indexOf("armory_snapshot_ranks"));
    expect(lines.filter((line) => line.startsWith("::warning::"))).toEqual([
      "::warning::armory eu: rank snapshot failed (Armory RPC armory_snapshot_ranks HTTP 400); the profiles of this run are saved",
    ]);
    expect(lines.join()).not.toMatch(/private data|copper-owls|example\.test/);
  });
  it("adds nothing to a good run", async () => {
    const { calls, lines } = await run(() => Response.json(12));
    expect(calls.at(-1)).toBe("armory_snapshot_ranks");
    expect(lines).toEqual(["armory eu: finished"]);
  });
  it("prints the counts of a run outside the public workflow", async () => {
    const { lines } = await run(() => Response.json(12), "");
    expect(JSON.parse(lines[0])).toMatchObject({ calls: 1, guilds: { unchanged: 1 } });
  });
  it("is sent once: an answer lost near midnight must not save a second day", async () => {
    const { calls, lines } = await run(() => new Response(null, { status: 503 }));
    expect(calls.filter((name) => name === "armory_snapshot_ranks")).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith("::warning::"))).toHaveLength(1);
  });
});
