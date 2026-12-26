/**
 * Importing this file refuses every network connection from this Node process that is not to this machine. The local
 * memory reports import it, and `buildOffline` loads it into the build and all its child processes, so neither can
 * read or write real storage, whatever credentials the shell holds.
 */
import { spawnSync } from "node:child_process";
import net from "node:net";

const LOCAL = /^(?:localhost|127(?:\.\d+){3}|::1|\[::1\])$/i;
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  // Node calls this with (options, cb), (port, host, cb), (path, cb), or its own [options, cb].
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" && first ? (first.path ? null : first.host) : Number.isNaN(Number(first)) ? null : typeof args[1] === "string" ? args[1] : undefined;
  if (host && !LOCAL.test(host)) {
    process.nextTick(() => this.destroy(new Error(`offline: a connection to ${host} was refused`)));
    return this;
  }
  return connect.apply(this, args);
};

/** `env` without storage, database and deploy credentials, and with this guard in every Node process started with it. */
export function offlineEnv(env = process.env) {
  const kept = Object.entries(env).filter(([name]) => !/^(?:R2_|GAME_DATA_|SUPABASE_|VIEWS_|CLOUDFLARE_|CF_|AWS_|EVERLOOT_KB_RELEASE_KEY$)/i.test(name));
  return { ...Object.fromEntries(kept), NODE_OPTIONS: `${env.NODE_OPTIONS ?? ""} --import=${import.meta.url}`.trim(), NEXT_TELEMETRY_DISABLED: "1", WRANGLER_SEND_METRICS: "false" };
}

/** `npm run cf:build` in `cwd`, without a network. */
export function buildOffline(cwd) {
  console.error("building the Worker offline (several minutes) ...");
  const built = spawnSync("npm run cf:build", { cwd, env: offlineEnv(), stdio: ["ignore", "ignore", "inherit"], shell: true });
  if (built.status !== 0) throw new Error("npm run cf:build failed");
}
