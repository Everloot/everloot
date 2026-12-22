import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const guard = new URL("./offline.mjs", import.meta.url).href;
/** Run a module in its own process, as the build does: the guard changes the process it is loaded into. */
function run(code: string, env: Record<string, string> = {}) {
  const done = spawnSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, NODE_OPTIONS: "", ...env }, encoding: "utf8", timeout: 20_000 });
  return `${done.stdout}${done.stderr}`.trim();
}

describe("offline guard", () => {
  it("refuses every way Node connects to another host, and leaves this machine reachable", () => {
    // 192.0.2.1 is reserved for documentation: nothing answers there.
    const out = run(`
      import ${JSON.stringify(guard)};
      import http from "node:http"; import https from "node:https"; import net from "node:net";
      const why = (e) => /offline: a connection to \\S+ was refused/.test(String(e.cause ?? e)) ? "refused" : String(e.cause ?? e);
      const request = (m, url) => new Promise((ok) => m.get(url, () => ok("answered")).on("error", (e) => ok(why(e))));
      const socket = (...a) => new Promise((ok) => net.connect(...a).on("connect", () => ok("connected")).on("error", (e) => ok(why(e))));
      const server = http.createServer((q, r) => r.end("here")).listen(0, "127.0.0.1", async () => {
        const { port } = server.address();
        console.log([await fetch("https://192.0.2.1/").then(() => "answered", why), await fetch("https://storage.invalid/").then(() => "answered", why),
          await request(http, "http://192.0.2.1/"), await request(https, "https://192.0.2.1/"), await socket(80, "192.0.2.1"), await socket({ port: 80, host: "192.0.2.1" }),
          await (await fetch(\`http://127.0.0.1:\${port}/\`)).text(), await request(http, \`http://localhost:\${port}/\`).then((r) => r === "refused" ? r : "allowed")].join(" "));
        process.exit(0);
      });`);
    expect(out).toBe("refused refused refused refused refused refused here allowed");
  });

  it("gives a build no storage credential, and guards the processes it starts", () => {
    const out = run(`
      import { offlineEnv } from ${JSON.stringify(guard)};
      import { spawnSync } from "node:child_process";
      const code = 'fetch("https://192.0.2.1/").catch((e) => console.log(String(e.cause), process.env.R2_ACCESS_KEY_ID, process.env.KEPT))';
      process.stdout.write(spawnSync(process.execPath, ["-e", code], { env: offlineEnv(), encoding: "utf8" }).stdout);`,
    { R2_ACCESS_KEY_ID: "synthetic", KEPT: "kept" });
    expect(out).toBe("Error: offline: a connection to 192.0.2.1 was refused undefined kept");
  });
});
