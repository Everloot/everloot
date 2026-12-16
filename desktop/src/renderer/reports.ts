import type { ReportInfo, ReportQuery } from "../shared/reports";
import { categoryLabel } from "../shared/ledger";
import { esc, gold } from "./format";
import { emptyState } from "./parts";
import type { CombatLogEncounterSummary, CombatLogParticipant, CombatLogReport, CombatLogSummary } from "../shared/combat-log";

const money = (n: number | null) => n === null ? "—" : `${n < 0 ? "−" : ""}${gold(Math.abs(n))}`;
const option = (value: string, label: string, selected: string) => `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`;

const combatAmount = (amount: number | null) => amount === null ? "Unknown" : amount.toLocaleString();

function participantName(player: CombatLogParticipant, index: number, hideNames: boolean): string {
  if (hideNames) return player.selected ? "Your character" : `Player ${index + 1}`;
  const name = player.name ? esc(player.name) : player.selected ? "Your character" : `Unnamed player ${index + 1}`;
  return player.selected && player.name ? `${name} (you)` : name;
}

function combatFight(pull: CombatLogSummary, hideNames: boolean): string {
  const time = pull.startedAt ? `${esc(pull.startedAt.slice(0, 16).replace("T", " "))} UTC · ` : "";
  const selected = pull.participants.find(player => player.selected);
  const observed = pull.kind === "pvp-observation";
  const title = pull.kind === "encounter"
    ? `Encounter ${pull.encounterId} · ${pull.result === "success" ? "Kill" : pull.result === "failure" ? "Wipe" : "Outcome unknown"}`
    : pull.kind === "arena" ? `Arena · ${pull.result === "win" ? "Win" : pull.result === "loss" ? "Loss" : "Outcome unknown"}` : "PvP damage";
  const group = pull.kind === "encounter"
    ? ` · Difficulty ${pull.difficultyId} · Group size ${pull.groupSizeAtStart}${pull.groupSizeAtStart === pull.groupSizeAtEnd ? "" : ` → ${pull.groupSizeAtEnd}`}` : "";
  let damage = selected?.damageDone == null ? "Damage unknown" : `${combatAmount(selected.damageDone)} damage by you`;
  if (!observed && selected?.damageDone != null && pull.elapsedMs && pull.elapsedMs > 0) {
    damage += ` · ${combatAmount(Math.round(selected.damageDone * 1000 / pull.elapsedMs))} DPS`;
  }
  if (pull.petDamage !== undefined) damage += ` · ${pull.petDamage === null ? "Pet damage unknown" : `${combatAmount(pull.petDamage)} attributed pet damage`}`;
  if (observed && selected?.damageTaken != null) {
    const taken = `${combatAmount(selected.damageTaken)} damage taken by you`;
    damage = selected.damageDone === null ? taken : `${damage} · ${taken}`;
  }
  const span = pull.elapsedMs === null ? "Duration unknown" : `${(pull.elapsedMs / 1000).toFixed(2)} s`;
  const interval = pull.elapsedMs === null ? "Time between first and last recorded hits unknown" : `${span} between first and last recorded hits`;
  const castGap = pull.ownCastGapMs === undefined ? "" : `<p class="muted small">${(pull.ownCastGapMs / 1000).toFixed(1)} s longest interval between your recorded successful casts. Movement, auto-attacks and encounter downtime can occur during that interval.</p>`;
  const players = pull.participants.map((player, index) => `<tr><th scope="row">${participantName(player, index, hideNames)}</th><td>${player.side === "group" ? "Group" : player.side === "opponent" ? "Opponent" : "Unknown"}</td>
    <td>${combatAmount(player.damageDone)}</td>${observed ? "" : `<td>${combatAmount(player.healingDone)}</td>`}<td>${combatAmount(player.damageTaken)}</td>${observed ? "" : `<td>${player.casts}</td><td>${player.interrupts}</td><td>${player.dispels}</td><td>${player.buffs}</td><td>${player.debuffs}</td><td>${player.deaths}</td><td>${player.killingBlows}</td>`}</tr>`).join("");
  const spells = pull.participants.map((player, index) => player.spells.length ? `<details data-combat-pull="${pull.provenance.endLine}:${index}"><summary>${participantName(player, index, hideNames)} · Abilities (${player.spells.length})</summary>
    <div class="report-table"><table><thead><tr><th>Ability</th><th>Damage</th><th>Hits</th>${observed ? "" : "<th>Healing</th><th>Casts</th><th>Interrupts</th><th>Dispels</th><th>Buffs</th><th>Debuffs</th>"}</tr></thead>
    <tbody>${player.spells.map(spell => `<tr><th scope="row">${spell.spellId === 0 ? "Melee" : spell.name ? `${esc(spell.name)} (#${spell.spellId})` : `Spell ${spell.spellId}`}</th><td>${combatAmount(spell.damage)}</td><td>${spell.hits}</td>${observed ? "" : `<td>${combatAmount(spell.healing)}</td><td>${spell.casts}</td><td>${spell.interrupts}</td><td>${spell.dispels}</td><td>${spell.buffs}</td><td>${spell.debuffs}</td>`}</tr>`).join("")}</tbody></table></div></details>` : "").join("");
  return `<details data-combat-pull="${pull.provenance.endLine}"><summary>${title} · ${pull.participants.length} recorded players · ${damage}</summary>
    <p class="muted small">${observed ? interval : `${pull.mapId === null ? "Map unknown" : `Map ${pull.mapId}`}${group} · ${span}`}</p>
    ${castGap}
    ${pull.detailLimited ? '<p role="status">Some player or spell details exceeded this report’s limits.</p>' : ""}
    <div class="report-table"><table><thead><tr><th>Player</th><th>Side</th><th>Damage</th>${observed ? "" : "<th>Healing</th>"}<th>Damage taken</th>${observed ? "" : "<th>Casts</th><th>Interrupts</th><th>Dispels</th><th>Buffs</th><th>Debuffs</th><th>Deaths</th><th>Killing blows</th>"}</tr></thead><tbody>${players}</tbody></table></div>
    ${spells}<p class="muted small">${time}Forever ${pull.provenance.clientVersion} · Format ${pull.provenance.formatVersion} · Header on line ${pull.provenance.headerLine} · Log lines ${pull.provenance.startLine}–${pull.provenance.endLine}</p></details>`;
}

function bossReports(encounters: CombatLogEncounterSummary[], total: number, hideNames: boolean): string {
  const runs = new Map<string, { run: NonNullable<CombatLogEncounterSummary["dungeonRun"]>; fights: CombatLogEncounterSummary[] }>();
  const other: CombatLogEncounterSummary[] = [];
  for (const fight of encounters) {
    const run = fight.dungeonRun;
    if (!run) { other.push(fight); continue; }
    const key = JSON.stringify([fight.mapId, fight.difficultyId, run.startedAt, run.endedAt]);
    if (!runs.has(key)) runs.set(key, { run, fights: [] });
    runs.get(key)!.fights.push(fight);
  }
  const sessions = [...runs.values()].map(({ run, fights }) => {
    const start = new Date(run.startedAt * 1000).toISOString().slice(0, 16).replace("T", " ");
    return `<details data-combat-pull="run:${fights[0].provenance.endLine}"><summary>${esc(run.name)} · ${fights.length} boss ${fights.length === 1 ? "pull" : "pulls"}</summary>
      <p class="muted small">${start} UTC</p>${fights.slice().reverse().map((fight) => combatFight(fight, hideNames)).join("")}</details>`;
  }).join("");
  return `${sessions ? `<h3>Dungeon runs</h3>${sessions}` : ""}${other.length || !sessions
    ? `<h3>${sessions ? "Other boss encounters" : `Boss encounters (${encounters.length} of ${total})`}</h3>${other.map((fight) => combatFight(fight, hideNames)).join("")}` : ""}`;
}

export function combatReport(report?: CombatLogReport, reading = false, error = "", hideNames = false): string {
  const pulls = report?.status === "ready" ? `<p class="muted small">Damage and healing credit goes to the direct player source. Damage excludes overkill and healing excludes overheal. Ability rows show the amounts this file supplied.</p>
    ${report.totalEncounters ? bossReports(report.encounters, report.totalEncounters, hideNames) : ""}
    ${report.totalArenas ? `<h3>Arena matches (${report.arenas.length} of ${report.totalArenas})</h3>${report.arenas.map((fight) => combatFight(fight, hideNames)).join("")}` : ""}
    ${report.totalPvpObservations ? `<h3>Observed PvP damage (${report.pvpObservations.length} of ${report.totalPvpObservations})</h3><p class="muted small">Each entry groups readable hits involving your character and hostile players up to a log boundary, such as a zone change. PvP mode and match result are unknown.</p>${report.pvpObservations.map((fight) => combatFight(fight, hideNames)).join("")}` : ""}` : "";
  const status = reading ? "Reading the combat log…" : error ? esc(error) : report?.status === "unwritten"
    ? "This combat log is empty. Check that Advanced Combat Logging is enabled, record a fight, then stop combat logging before opening the file again."
    : report?.status === "basic" ? "Advanced Combat Logging was off when WoW started this log. Stop combat logging, enable Advanced Combat Logging under Network, then start a new capture."
    : report?.status === "unsupported" ? "No supported Forever advanced log header was found. Enable Advanced Combat Logging before recording."
    : report?.status === "choose-character" ? "Everloot could not identify one recording character. Enter a character GUID and open the log again."
    : report?.status === "empty" ? "No completed boss encounters, marked arena matches, or direct PvP damage with this character were found."
      : report?.status === "ready" ? `Found ${report.totalEncounters} boss encounters, ${report.totalArenas} arena matches, and ${report.totalPvpObservations} PvP damage observations.` : "";
  return `<section><h2>Combat log</h2><p class="muted small">Open a Forever <code>WoWCombatLog</code> text file to see boss encounters, marked arenas and observed PvP. After a dungeon run stops, reload or log out in WoW to save its boundaries for grouping here. Your own boss and arena summaries can sync to private history for a linked character. The group report stays in this window until cleared or the app quits.</p>
    <form id="combatLogForm" class="report-controls">
      <button type="submit" class="btn" value="latest" ${reading ? "disabled" : ""}>Open latest combat log</button>
      <button type="submit" class="btn" value="file" ${reading ? "disabled" : ""}>Choose log file</button>
      <label>Character GUID (optional)<input id="combatLogGuid" name="combatLogGuid" maxlength="64" autocomplete="off" spellcheck="false" aria-describedby="combatLogHint" ${reading ? "disabled" : ""}></label>
      ${report?.status === "ready" && !reading ? `<button type="button" class="btn" id="combatLogHideNames" aria-pressed="${hideNames}">Hide player names</button>` : ""}
      ${report && !reading ? '<button type="button" class="btn" id="combatLogClear">Clear results</button>' : ""}
    </form>
    <p id="combatLogHint" class="muted small">Leave the GUID blank for automatic detection. To choose a character, use <code>/dump UnitGUID("player")</code> in WoW out of combat.</p>
    ${status ? `<p role="status">${status}</p>` : ""}${pulls}</section>`;
}

export function reportsView(info: ReportInfo | undefined, q: ReportQuery, rowPage = 0,
  combat?: { report?: CombatLogReport; reading: boolean; error: string; hideNames?: boolean }): string {
  const head = `<div class="page reports"><div class="head"><h1>Reports</h1></div>${combatReport(combat?.report, combat?.reading, combat?.error, combat?.hideNames)}<h2>Local ledger</h2><p class="muted">Your local ledger in Everloot Desktop App. Nothing from this report is uploaded.</p>`;
  if (!info) return `${head}<p role="status">Reading the local ledger…</p></div>`;
  const warning = info.unreadable ? '<p role="status">Some account save files could not be read. Open Upload to inspect them.</p>' : "";
  if (!info.hasLedger) return `${head}${warning}${emptyState({ cause: "No local ledger yet", step: "Play with the addon 0.3.22+; it records locally. Log out or /reload to write the save file.", action: { label: "Open Addon", page: "addon" } }, "")}</div>`;
  const scope = JSON.stringify([q.account ?? "", q.character ?? ""]);
  const scopes = option(JSON.stringify(["", ""]), "All accounts", scope) + info.accounts.map(a => option(JSON.stringify([a.id, ""]), `Account: ${a.id}`, scope) + a.characters.map(c => option(JSON.stringify([a.id, c.key]), `${a.id} / ${c.name}`, scope)).join("")).join("");
  const controls = `<div class="report-controls">
    <label>Period<select id="reportPeriod">${[7, 14, 30, 90, "all"].map(p => option(String(p), p === "all" ? "Full ledger window" : `${p} days`, String(q.period ?? 30))).join("")}</select></label>
    <label>Metric<select id="reportMetric">${[["profit", "Profit"], ["sales", "Sales"], ["purchases", "Purchases"], ["expenses", "Expenses by category"]].map(([v, l]) => option(v, l, q.metric ?? "profit")).join("")}</select></label>
    <label>Scope<select id="reportScope">${scopes}</select></label>
    <label>Item<select id="reportItem">${option("", "All items", q.item ?? "")}${info.items.map(i => option(i, i, q.item ?? "")).join("")}</select></label>
    <label class="switch"><input type="checkbox" id="reportCumulative" ${q.cumulative ? "checked" : ""}>Cumulative</label>
  </div>`;
  const notes = `<p class="muted small">${esc(info.from)} – ${esc(info.to)} · UTC days · Own-alt transfers excluded when multiple characters are selected. Sales are paid auctions; purchases are auction and vendor purchases. Profit is recorded income minus spending.</p>
    <p class="muted small">Change compares the preceding ${info.days.length} UTC days.${info.previousComplete ? "" : " The retained ledger does not cover the whole previous period; comparisons use only available records."} A dash means no previous total, or no recorded units. Units for profit count both incoming and outgoing items.</p>`;
  if (!info.rows.length) return `${head}${warning}${controls}${notes}${emptyState({ cause: "No activity matches these filters", step: "Try the full ledger window or another metric.", action: { label: "Reset filters", page: "reports-reset" } }, "")}</div>`;
  const values = info.days.map(d => d.total);
  const low = Math.min(0, ...values), high = Math.max(0, ...values), range = high - low || 1;
  const y = (n: number) => 170 - (n - low) / range * 150;
  const x = (i: number) => 70 + i / Math.max(1, values.length - 1) * 640;
  const chart = `<figure class="report-chart"><figcaption>${q.cumulative ? "Cumulative" : "Daily"} ${esc(q.metric ?? "profit")} · ${money(info.total)} total</figcaption>
    <svg viewBox="0 0 740 210" role="img" aria-label="${q.cumulative ? "Cumulative" : "Daily"} totals in copper, UTC days">
    <text x="0" y="18">${esc(money(high))}</text><text x="0" y="185">${esc(money(low))}</text>
    <line x1="70" x2="710" y1="${y(0)}" y2="${y(0)}" class="report-zero"/>
    <polyline points="${values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}"/>
    ${info.days.map((d, i) => `<circle cx="${x(i)}" cy="${y(d.total)}" r="3"><title>${d.date}: ${esc(money(d.total))}</title></circle>`).join("")}
    <text x="70" y="205">${info.from}</text><text x="710" y="205" text-anchor="end">${info.to}</text></svg>
    <details><summary>Daily values</summary><table><thead><tr><th>UTC day</th><th>Total</th></tr></thead><tbody>${info.days.map(d => `<tr><td>${d.date}</td><td>${money(d.total)}</td></tr>`).join("")}</tbody></table></details></figure>`;
  const categories = q.metric === "expenses" ? `<h2>Expenses by category</h2><table><thead><tr><th>Category</th><th>Total</th></tr></thead><tbody>${info.categories.map(c => `<tr><td>${esc(categoryLabel(c.category))}</td><td>${money(c.total)}</td></tr>`).join("")}</tbody></table>` : "";
  const offset = Math.min(rowPage, Math.floor((info.rows.length - 1) / 100)) * 100;
  const rows = info.rows.slice(offset, offset + 100).map(r => `<tr><td>${esc(r.item || "No item recorded")}</td><td>${r.units ?? "—"}</td><td>${money(r.total)}</td><td>${money(r.average)}</td><td>${money(r.previous)}</td><td>${r.change === null ? "—" : `${r.change > 0 ? "+" : ""}${r.change.toFixed(1)}%`}</td></tr>`).join("");
  return `${head}${warning}${controls}${notes}${chart}${categories}<h2>By item</h2><div class="report-table"><table><thead><tr><th>Item</th><th>Units</th><th>Total</th><th>Average per unit</th><th>Previous total</th><th>Change</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="report-paging"><button class="btn" id="reportPrevious" ${offset === 0 ? "disabled" : ""}>Previous</button><span>${offset + 1}–${Math.min(offset + 100, info.rows.length)} of ${info.rows.length} items</span><button class="btn" id="reportNext" ${offset + 100 >= info.rows.length ? "disabled" : ""}>Next</button></div></div>`;
}
