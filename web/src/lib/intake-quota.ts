import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { edgeClientIp, onTrustedEdge } from "./platform";

export interface QuotaResult { allowed: boolean; retryAfter: number }

/**
 * The identity of an IPv6 caller is its /64 prefix: one host or home is usually handed a whole /64,
 * so counting full addresses would give it endless buckets (and votes). IPv4-mapped addresses count as
 * their IPv4 address. Equivalent spellings give the same result.
 */
export function ipv6Subscriber(ip: string): string {
  const host = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mapped) {
    const [hi, lo] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
    return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
  }
  const [head, tail = ""] = host.split("::");
  const left = head ? head.split(":") : [];
  const right = host.includes("::") ? (tail ? tail.split(":") : []) : [];
  const groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/** Production admission is atomic in Postgres; the local adapter is only for development. */
export function createIntakeQuota(opts: {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
} = {}) {
  const env = opts.env ?? process.env;
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const local = new Map<string, { count: number; resetAt: number }>();
  const url = env.SUPABASE_URL?.trim();
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const production = env.NODE_ENV === "production";

  async function consume(scope: "request" | "install" | "mcp" | "api" | "form" | "market" | "lookup" | "guild-directory", value: string): Promise<QuotaResult> {
    if (url && secret) {
      const key = createHmac("sha256", secret).update(`${scope}:${value}`).digest("hex");
      const response = await doFetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/consume_intake_quota`, {
        method: "POST", cache: "no-store", signal: AbortSignal.timeout(5000),
        headers: { apikey: secret, authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ p_scope: scope, p_key: key }),
      });
      if (!response.ok) throw new Error("Quota storage unavailable");
      const rows = await response.json();
      const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
      if (!row || typeof row.allowed !== "boolean" || !Number.isInteger(row.retry_after) || row.retry_after < 0 || row.retry_after > 3600 ||
        (!row.allowed && row.retry_after === 0)) throw new Error("Invalid quota response");
      return { allowed: row.allowed, retryAfter: row.retry_after };
    }
    if (production || url || secret) throw new Error("Quota storage is not configured");
    const time = now();
    // Expired development identities must not accumulate for the lifetime of the process.
    for (const [key, bucket] of local) if (bucket.resetAt <= time) local.delete(key);
    const limits: [string, number][] = scope === "request" ? [["global", 10000], [`ip:${value}`, 200]]
      : scope === "mcp" ? [["mcp_global", 5000], [`mcp:${value}`, 200]]
      : scope === "api" ? [["api_global", 3000], [`api:${value}`, 30]]
      : scope === "form" ? [["form_global", 2000], [`form:${value}`, 30]]
      : scope === "market" ? [["market_global", 5000], [`market:${value}`, 200]]
      : scope === "lookup" ? [["lookup_global", 300], [`lookup:${value}`, 20]]
      : scope === "guild-directory" ? [["guild_directory_global", 20000], [`guild-directory:${value}`, 200]]
      : [[`install:${value}`, 20]];
    const retryAfter = Math.max(0, ...limits.map(([key, limit]) => {
      const bucket = local.get(key);
      return bucket && bucket.count >= limit ? Math.ceil((bucket.resetAt - time) / 1000) : 0;
    }));
    if (retryAfter) return { allowed: false, retryAfter };
    for (const [key] of limits) {
      const bucket = local.get(key) ?? { count: 0, resetAt: time + 3_600_000 };
      bucket.count++;
      local.set(key, bucket);
    }
    return { allowed: true, retryAfter: 0 };
  }

  function clientIp(req: Request): string {
    if (!production && !onTrustedEdge(env)) return "local";
    const ip = edgeClientIp(req, env) ?? "";
    if (!isIP(ip)) throw new Error("Trusted client IP is unavailable");
    return isIP(ip) === 6 ? ipv6Subscriber(ip) : ip;
  }

  return {
    async request(req: Request) {
      return consume("request", clientIp(req));
    },
    /**
     * Public MCP: its own per-IP bucket, so AI clients cannot use up a player's upload allowance.
     * With EVERLOOT_MCP_QUOTA_SCOPE=mcp (set only after 20261010120000_mcp_quota_scope.sql is
     * applied) it also gets its own hourly global bucket; before that, the "mcp:" prefix changes
     * the hashed key and the global bucket is shared with intake.
     */
    async mcp(req: Request) {
      if (env.EVERLOOT_MCP_QUOTA_SCOPE === "mcp") return consume("mcp", clientIp(req));
      return consume("request", `mcp:${clientIp(req)}`);
    },
    /**
     * A signed-in assistant connection: its own bucket per grant, the MCP's per-key size, instead of its address.
     * ChatGPT and Claude call from shared provider addresses, so an address bucket would let one busy user block
     * every other connection behind the same address.
     */
    async mcpGrant(grantId: string) {
      if (env.EVERLOOT_MCP_QUOTA_SCOPE === "mcp") return consume("mcp", `grant:${grantId}`);
      return consume("request", `mcp:grant:${grantId}`);
    },
    /**
     * Market prices: its own per-IP bucket, so a price poller cannot use up an upload allowance. With
     * EVERLOOT_MARKET_QUOTA_SCOPE=market (set only after 20261104120000_market_quota_scope.sql is applied) it
     * also gets its own hourly global bucket, so the desktop app's polls cannot starve the public MCP; before
     * that, the MCP's scope rules as before. The CDN answers repeats; this counts the misses.
     */
    async market(req: Request) {
      if (env.EVERLOOT_MARKET_QUOTA_SCOPE === "market") return consume("market", clientIp(req));
      if (env.EVERLOOT_MCP_QUOTA_SCOPE === "mcp") return consume("mcp", `market:${clientIp(req)}`);
      return consume("request", `market:${clientIp(req)}`);
    },
    /**
     * A keyed hash of the upload address, for the market's one-voice-per-address rule. The address
     * itself is never stored; the hash lives only in the private upload object and is never published.
     * Undefined when no trusted address is available.
     */
    reporter(req: Request): string | undefined {
      try {
        return createHmac("sha256", secret || "everloot-dev-reporter").update(`reporter:${clientIp(req)}`).digest("hex").slice(0, 16);
      } catch {
        return undefined;
      }
    },
    /**
     * The install id of a Polestar Recorder upload: `ps-`, a keyed hash of the character id the browser sent (itself a
     * hash, never a name), `-`, and a keyed hash of the upload address. Readers fold ids that share either half into
     * one voter (kb/src/recorder-installs.ts). Undefined when no trusted address is available.
     */
    recorderInstall(req: Request, character: string): string | undefined {
      try {
        const mac = (label: string, value: string) => createHmac("sha256", secret || "everloot-dev-reporter").update(`${label}:${value}`).digest("hex").slice(0, 16);
        return `ps-${mac("recorder-character", character)}-${mac("recorder-address", clientIp(req))}`;
      } catch {
        return undefined;
      }
    },
    /**
     * The waitlist, the player opt-out and the guild hide form. With EVERLOOT_FORM_QUOTA_SCOPE=form (set only after
     * 20261030120000_form_quota_scope.sql is applied) they count against their own hourly global and per-IP buckets,
     * so a burst of form posts cannot turn away uploads; before that, the request scope as before.
     */
    async form(req: Request) {
      if (env.EVERLOOT_FORM_QUOTA_SCOPE === "form") return consume("form", clientIp(req));
      return consume("request", clientIp(req));
    },
    /**
     * Anonymous bulk reads (the corpus feed and the drop list): their own hourly global and per-IP
     * buckets, only used when EVERLOOT_DATA_GUARD=1, after 20261019120000_data_guard.sql is applied.
     */
    async api(req: Request) {
      return consume("api", clientIp(req));
    },
    /**
     * The on-demand armory lookup (armory-lookup.ts), which calls Blizzard: 300 an hour site-wide and 20 per address,
     * after 20261117150000_armory_lookup.sql is applied. Before that the scope is refused and no lookup runs.
     */
    async lookup(req: Request) {
      return consume("lookup", clientIp(req));
    },
    /**
     * The in-game guild directory Desktop fetches (/api/progression/guilds): 200 an hour per address, so a Desktop run
     * (one request per realm, at most six) never spends the bulk endpoints' allowance. With
     * EVERLOOT_GUILD_DIRECTORY_QUOTA_SCOPE=guild-directory (set only after 20261203160000_guild_directory_revision.sql
     * is applied) it also has its own hourly global bucket of 20,000; before that the `guild-directory:` prefix makes
     * its per-address bucket inside the request scope, whose global 10,000 uploads share.
     */
    async guildDirectory(req: Request) {
      if (env.EVERLOOT_GUILD_DIRECTORY_QUOTA_SCOPE === "guild-directory") return consume("guild-directory", clientIp(req));
      return consume("request", `guild-directory:${clientIp(req)}`);
    },
    install(installId: string) { return consume("install", installId); },
    /**
     * Private sync (POST /api/me/characters/sync): 20 requests an hour per sync:own key, given as its SHA-256 hash.
     * It borrows the install scope, which every applied quota function has, so no migration: the `sync:` prefix makes
     * its own bucket, and is longer than any install id can be.
     */
    syncKey(keyHash: string) { return consume("install", `sync:${keyHash}`); },
    async prune() {
      if (!url || !secret) {
        if (production) throw new Error("Quota storage is not configured");
        return;
      }
      const cutoff = new Date(now() - 86_400_000).toISOString();
      const response = await doFetch(`${url.replace(/\/$/, "")}/rest/v1/intake_quota_buckets?reset_at=lt.${encodeURIComponent(cutoff)}`, {
        method: "DELETE", cache: "no-store", signal: AbortSignal.timeout(5000),
        headers: { apikey: secret, authorization: `Bearer ${secret}` },
      });
      if (!response.ok) throw new Error("Quota cleanup failed");
    },
  };
}

export const intakeQuota = createIntakeQuota();
