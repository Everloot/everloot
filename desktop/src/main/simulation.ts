import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, open, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { buildSimulationRequest, record, SIMULATION_ENGINE, SIMULATION_SCENARIO } from "./simulation-profile";

export { buildSimulationRequest, SIMULATION_ENGINE, SIMULATION_SCENARIO };

const runFile = promisify(execFile);
const CLI_SIZE = 34_483_712;
const CLI_FILENAME = "wowsimcli.exe";
const CLI_ERROR = "Select wowsimcli.exe extracted from the official WoWSims Forever v1.0.34 Windows x64 CLI archive.";

export type SimulationResult = ReturnType<typeof readSimulationResult> & {
  engine: typeof SIMULATION_ENGINE;
  scenario: typeof SIMULATION_SCENARIO;
  profile: ReturnType<typeof buildSimulationRequest>["profile"];
};

function finiteNonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function readSimulationResult(stdout: string) {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new Error("WoWSims returned unreadable results.");
  }
  const result = record(value);
  if (result && result.error !== null && result.error !== undefined) {
    throw new Error("WoWSims could not complete this scenario.");
  }
  const parties = record(result?.raidMetrics)?.parties;
  const players = Array.isArray(parties) && parties.length === 1 ? record(parties[0])?.players : undefined;
  const targets = record(result?.encounterMetrics)?.targets;
  if (result?.iterationsDone !== SIMULATION_SCENARIO.iterations || !Array.isArray(players) || players.length !== 1 ||
      !Array.isArray(targets) || targets.length !== SIMULATION_SCENARIO.targetCount) {
    throw new Error("WoWSims returned incomplete results.");
  }
  const dps = record(record(players[0])?.dps);
  const { avg, stdev, min, max } = dps ?? {};
  if (!finiteNonnegative(avg) || !finiteNonnegative(stdev) || !finiteNonnegative(min) || !finiteNonnegative(max) ||
      min > max || avg < min - 1e-9 || avg > max + 1e-9) {
    throw new Error("WoWSims returned invalid DPS statistics.");
  }
  return { averageDps: avg, standardDeviationDps: stdev, minimumDps: min, maximumDps: max, iterations: result.iterationsDone };
}

async function readVerifiedCli(executablePath: string) {
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error("The pinned local WoWSims runner requires Windows x64.");
  }
  if (!isAbsolute(executablePath) || basename(executablePath).toLowerCase() !== CLI_FILENAME) {
    throw new Error(CLI_ERROR);
  }
  try {
    const file = await open(executablePath, "r");
    try {
      const stats = await file.stat();
      if (!stats.isFile() || stats.size !== CLI_SIZE) throw new Error(CLI_ERROR);
      const bytes = Buffer.alloc(CLI_SIZE);
      const { bytesRead } = await file.read(bytes);
      if (bytesRead !== CLI_SIZE || createHash("sha256").update(bytes).digest("hex") !== SIMULATION_ENGINE.executableSha256) {
        throw new Error(CLI_ERROR);
      }
      return bytes;
    } finally {
      await file.close();
    }
  } catch {
    throw new Error(CLI_ERROR);
  }
}

export async function runLocalSimulation(snapshotText: string, executablePath: string, assumptions: unknown): Promise<SimulationResult> {
  const { profile, request } = buildSimulationRequest(snapshotText, assumptions);
  const cli = await readVerifiedCli(executablePath);
  const directory = await mkdtemp(join(tmpdir(), "everloot-sim-"));
  const verified = join(directory, CLI_FILENAME);
  const input = join(directory, "scenario.json");
  let resultReady = false;
  try {
    // Run the verified bytes from this invocation's scratch directory.
    await writeFile(verified, cli, { flag: "wx", mode: 0o700 });
    await writeFile(input, JSON.stringify(request), { flag: "wx", mode: 0o600 });
    let stdout: string;
    try {
      ({ stdout } = await runFile(verified, ["sim", "--infile", input], {
        cwd: directory,
        env: { NODE_ENV: "production", SystemRoot: process.env.SystemRoot, TEMP: directory, TMP: directory },
        windowsHide: true,
        timeout: 30_000,
        maxBuffer: 4 * 1024 * 1024,
      }));
    } catch {
      throw new Error("WoWSims could not finish the local simulation.");
    }
    const result = readSimulationResult(stdout);
    resultReady = true;
    return { engine: SIMULATION_ENGINE, scenario: SIMULATION_SCENARIO, profile, ...result };
  } finally {
    await Promise.allSettled([rm(input, { force: true }), rm(verified, { force: true })]);
    try {
      await rmdir(directory);
    } catch {
      if (resultReady) throw new Error("WoWSims finished, but Desktop could not remove its temporary files.");
    }
  }
}
