import { SIMULATION_ENGINE, SIMULATION_SCENARIO } from "../main/simulation-profile";
import type { SimulationResult } from "../main/simulation";
import { esc } from "./format";

export interface SimulationViewState {
  running: boolean;
  error?: string;
  result?: SimulationResult;
}

const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function simulationView(state: SimulationViewState): string {
  const result = state.result;
  return `<div class="page"><div class="head"><h1>Simulation</h1></div>
    <p class="muted">Run a local gear benchmark with WoWSims Forever. This preview supports a level 60 Human Mage on build ${SIMULATION_ENGINE.gameBuild} with verified unmodified gear.</p>
    <section class="panel">
      <h2>Fireball benchmark</h2>
      <p>${SIMULATION_SCENARIO.durationSeconds} seconds against one level ${SIMULATION_SCENARIO.targetLevel} target. ${SIMULATION_SCENARIO.rotation}. No group buffs or consumables.</p>
      <p class="small fg2">Copy your character from <strong>Characters → Details → Sim profile</strong> in Everloot. On Windows x64, extract <code>${SIMULATION_ENGINE.archiveName}</code> from <a href="${SIMULATION_ENGINE.releaseUrl}" target="_blank" rel="noreferrer">WoWSims Forever ${SIMULATION_ENGINE.version}</a>. Desktop verifies the executable before running it.</p>
      <form id="simulationForm" class="stack">
        <label>Character profile<textarea id="simulationProfile" name="simulationProfile" rows="5" maxlength="65536" required autocomplete="off" spellcheck="false" ${state.running ? "disabled" : ""}></textarea></label>
        <label class="switch"><input type="checkbox" name="simulationBaseline" required ${state.running ? "disabled" : ""}> Run this benchmark with Legacy perks and pets disabled</label>
        <button type="submit" class="btn" ${state.running ? "disabled" : ""}>Choose executable and run</button>
      </form>
      ${state.running || state.error ? `<p role="status">${state.running ? "Running the local simulation…" : esc(state.error!)}</p>` : ""}
    </section>
    ${result ? `<section class="panel" aria-label="Simulation result">
      <h2>Predicted damage</h2><p><strong>${number(result.averageDps)} average DPS</strong> over ${result.iterations} trials</p>
      <p class="small fg2">Range ${number(result.minimumDps)}–${number(result.maximumDps)} DPS · Standard deviation ${number(result.standardDeviationDps)} DPS</p>
      <p class="small fg2">WoWSims ${result.engine.version} · Forever ${result.engine.gameBuild} · Hotfix ${result.engine.hotfixPush} · Seed ${result.scenario.seed}</p>
    </section>` : ""}</div>`;
}
