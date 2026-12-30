import { reportAt } from "./reports";
import type { ReportQuery } from "../shared/reports";
import { BrowserWindow, Notification, app, clipboard, dialog, ipcMain, net, powerMonitor, screen, session, shell } from "electron";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadProviders } from "../../../companion/src/providers/config";
import { siteItemSearch } from "../../../companion/src/bridge/engine";
import type { AddonInfo, AppState, AskInfo, DataUsage, Job, MarketInfo, PriceLookup, Settings } from "../shared/types";
import { JOBS } from "../shared/types";
import { reportDiagnostics } from "../shared/diagnostics";
import { presetFor, type ProviderKind } from "../shared/providers";
import { accountInfo, accountKeyForSite, signIn, signOut } from "./account";
import { encodeAuctionLedgerReport } from "./auction-ledger-report";
import { gameRunning, listBackups, restoreBackup } from "./backups";
import { createBuildsSync } from "./builds";
import { addonUpdateAction, compareVersions, installAddon, installedAddonVersion, newestAddonRelease, slotAddons } from "./addon";
import { fetchChanges } from "./changes";
import { createChat } from "./chat";
import { ownerCombatEntries, sendCombatHistory } from "./combat-history";
import { latestCombatLog, readCombatLog } from "./combat-log-import";
import type { CombatImportReceipt } from "../shared/combat-history";
import { isCombatLogPlayerGuid } from "../shared/combat-log";
import { DATA_NOTICE_BYTES, dataUsage, deleteLocalData } from "./data-folder";
import { localTools } from "./local-tools";
import { accountOf, createEngine } from "./engine";
import { connectInBrowser } from "./connect";
import { cooldownReport, writeCooldownReport } from "./cooldown-report";
import { allowedExternal } from "./external";
import { candidateRoots, detectGameFolders, foreverSuggestion, realFs, resolvePickedFolder } from "./game-folder";
import { newestScans, staleScans, summarizeFiles } from "./inspect";
import { onReconnect } from "./online";
import { companionJobs } from "./jobs";
import { loginItemOptions, startupLoginItemOptions } from "./login-item";
import { readLiveGold } from "./live-gold";
import { characterRealms, itemIdFrom, listRealms, ownRealms, priceRows, readPricesFile, suggestedRealms } from "./market";
import { writePrivateReport } from "./private-report";
import { auctionLedgerFromFiles, characterActivityFromFiles, characterRecipeFromFiles, charactersFromFiles, onFacts, peekFacts, readyFacts, saveFacts } from "./save-facts";
import { attachDungeonRuns } from "./dungeon-recordings";
import { useSaveReader } from "./save-reader";
import { loadSettings, mergeSettings, saveSettings } from "./settings";
import { allowedPermission, fromAppPage } from "./sender";
import { createTray } from "./tray";
import { checkForUpdates, fetchReleases, updateFrom } from "./updates";
import { downloadUpdate, failedAttempt, forgetAttempt, pruneInstallers, recordAttempt, runInstaller } from "./self-update";
import { fitWindow, readWindowState, writeWindowState } from "./window-state";
import { buildSimulationRequest, runLocalSimulation, type SimulationResult } from "./simulation";
import { siteReadsRuns } from "../../../companion/src/site-collects";

/** The same folder the command line uses (`companion/src/cli.ts` defaultStatePath), so both share sent.json. */
function dataFolder(): string {
  // EVERLOOT_DATA_DIR points a development run at a scratch folder instead of the real one.
  if (process.env.EVERLOOT_DATA_DIR) return process.env.EVERLOOT_DATA_DIR;
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Everloot");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Everloot");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "everloot");
}

/**
 * Remembers one network answer for a while, so opening a page twice does not ask the site twice.
 * The key (the site address) is part of it: another site in Settings is asked at once.
 */
function cached<T>(ms: number, load: () => Promise<T>, key: () => string = () => ""): () => Promise<T> {
  let value: { at: number; key: string; data: T } | null = null;
  return async () => {
    const k = key();
    if (value && value.key === k && Date.now() - value.at < ms) return value.data;
    const data = await load();
    value = { at: Date.now(), key: k, data };
    return data;
  };
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const data = dataFolder();
  const settingsPath = join(data, "settings.json");
  const loaded = loadSettings(settingsPath);
  let settings: Settings = loaded.settings;
  const jobs = companionJobs(data, () => settings);
  loaded.error = [loaded.error, ...jobs.notices].filter(Boolean).join("\n") || null;
  const engine = createEngine(jobs.deps);
  // The account files are parsed on a worker thread; its bundle is read with fs, which reads inside app.asar.
  useSaveReader({ code: () => readFileSync(join(__dirname, "parse-worker.cjs"), "utf8"), log: (text) => engine.log("error", text) });
  let win: BrowserWindow | null = null;
  let tray: ReturnType<typeof createTray> | null = null;
  let quitting = false;
  /** The data folder was emptied: nothing is written to it again before the app starts over. */
  let wiped = false;

  const addonsDir = () => (settings.gameFolder ? join(settings.gameFolder, "Interface", "AddOns") : null);
  let update: AppState["update"] = null;
  /** A newer addon release the app did not install itself, for the tray. */
  let addonUpdate: string | null = null;
  let updateProgress: AppState["updateProgress"] = { stage: "idle", percent: 0, error: null };
  /** The verified installer, once downloaded, and the version it installs. */
  let downloaded: { path: string; version: string } | null = null;
  // Scan ages come from parsing each account file once per write (saveFacts). The pages call readyFacts first, so the
  // parse is the save reader's, off the main thread.
  const allScans = () => engine.snapshot().files.flatMap((f) => {
    try { return saveFacts(f).scans; } catch { return []; }
  });
  const knownScans = () => engine.snapshot().files.flatMap((f) => peekFacts(f)?.scans ?? []);
  const localCharacters = async () => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    return charactersFromFiles(files);
  };
  const chat = createChat(data, () => settings, localTools({
    characters: localCharacters,
    scans: async () => { await readyFacts(engine.snapshot().files); return newestScans(allScans()); },
    followed: () => settings.market.realms,
    status: () => {
      const e = engine.snapshot();
      const dir = addonsDir();
      return {
        version: app.getVersion(), gameFolder: settings.gameFolder, files: e.files.length, paused: e.paused,
        switches: { upload: settings.upload, prices: settings.prices, ask: settings.ask.enabled }, jobs: e.jobs,
        addonInstalled: dir ? installedAddonVersion(dir) : null, update,
        errors: e.log.filter((l) => l.level === "error").slice(-5),
      };
    },
  }), {
    characters: localCharacters,
    recipe: (id, recipeId) => characterRecipeFromFiles(engine.snapshot().files, id, recipeId),
    activity: (id) => characterActivityFromFiles(engine.snapshot().files, id),
    resolveItem: (name) => siteItemSearch(settings.endpoint)(name, AbortSignal.timeout(8_000)),
    liveGold: () => settings.gameFolder ? readLiveGold(settings.gameFolder) : Promise.resolve(null),
    prices: () => { const dir = addonsDir(); return dir ? readPricesFile(dir) : null; },
  });
  // Saved talent builds into the EverlootBuilds slot addon: after a key is saved, on the Addon page's button, and every 15 minutes.
  const builds = createBuildsSync({
    dataFolder: data,
    endpoint: () => settings.endpoint,
    addonsDir: () => addonsDir(),
    ready: () => Boolean(settings.consentedAt),
    paused: () => engine.snapshot().paused,
    onChange: () => broadcast(),
    log: (level, text) => engine.log(level, text),
  });
  const appState = (): AppState => ({ version: app.getVersion(), platform: process.platform, dataFolder: data, notice: loaded.error, settings, foreverFolder: foreverSuggestion(settings.gameFolder, settings.keptGameFolder, realFs), engine: engine.snapshot(), update, updateProgress, staleScans: staleScans(knownScans()), account: accountInfo(data), builds: builds.status(), links: jobs.links(engine.snapshot().files), runRecords: siteReadsRuns(join(data, "site-collects.json"), settings.endpoint), addonUpdate });
  const broadcast = () => {
    const s = appState();
    win?.webContents.send("state", s);
    tray?.update(s);
  };
  engine.onChange(broadcast);
  // The state push never parses: it shows the last facts read, and pushes again when the save reader has a new write's.
  engine.onChange((s) => { void readyFacts(s.files); });
  onFacts(() => broadcast());

  // Three system notifications only: answers landed in the game (so the player knows to /reload),
  // a newer addon exists, and a newer app exists (each once per version). Nothing else interrupts.
  const notify = (title: string, body: string, page: string) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, silent: true });
    n.on("click", () => show(page));
    n.show();
  };
  let lastAskAt: string | null = null;
  engine.onChange((s) => {
    const ask = s.jobs.ask;
    if (ask.state !== "ok" || ask.at === lastAskAt) return;
    lastAskAt = ask.at;
    const m = /^answered (\d+)/.exec(ask.message);
    if (m && Number(m[1]) > 0) notify("Everloot answered in game", `${m[1]} answer(s) written. Type /reload to read them.`, "ask");
  });
  // A newer app shows in the sidebar, on the Overview and in the tray, and once per version as a
  // notification unless the window is in front; clicking it opens the update panel.
  let desktopNoticed: string | null = null;
  const desktopUpdateLine = async () => {
    try {
      const check = updateFrom(await releases(), app.getVersion(), process.platform, Boolean(process.env.PORTABLE_EXECUTABLE_FILE));
      update = check.latest ? check : null;
      if (!update?.newer) return;
      broadcast();
      if (update.latest !== desktopNoticed && !win?.isFocused()) {
        desktopNoticed = update.latest;
        notify("Everloot update", update.installable
          ? `${update.latest} is out (you run ${update.current}). Click to update; your settings stay.`
          : `${update.latest} is out (you run ${update.current}). Click to download it.`, "update");
      }
    } catch { /* offline: keep what the last check found */ }
  };
  // A newer addon is installed by the app itself when Settings allows it (WoW reads the files only at login or /reload,
  // so swapping them while the game runs is safe). Otherwise, or when the install failed, it shows in the tray and once
  // per version as a notification. A failed version is not tried again until the app restarts.
  let addonNoticed: string | null = null;
  let addonInstalling = false;
  const addonAttempted = new Set<string>();
  /** One install at a time, from the Addon page or the release check. */
  const installAddonOnce = async (version: string, dir: string) => {
    if (addonInstalling) throw new Error("The addon is already being updated. Try again in a moment.");
    addonInstalling = true;
    try { return await installAddon({ version, endpoint: settings.endpoint, addonsDir: dir }); } finally { addonInstalling = false; }
  };
  const addonUpdateNotice = async () => {
    const dir = addonsDir();
    if (!dir) return;
    try {
      const installed = installedAddonVersion(dir);
      const latest = newestAddonRelease(await releases())?.version ?? null;
      const action = addonUpdateAction({ autoUpdate: settings.autoUpdateAddon, installed, latest, attempted: addonAttempted, installing: addonInstalling });
      if (action === "none" || !latest) {
        if (!addonInstalling && addonUpdate) { addonUpdate = null; broadcast(); }
        return;
      }
      if (action === "install") {
        addonAttempted.add(latest);
        try {
          await installAddonOnce(latest, dir);
          engine.log("info", `addon updated from ${installed} to ${latest}`);
          addonUpdate = null;
          broadcast();
          notify("Everloot addon updated", `Everloot addon updated to ${latest}. Type /reload in game.`, "addon");
          return;
        } catch (err) {
          engine.log("error", `addon update to ${latest} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (addonUpdate !== latest) { addonUpdate = latest; broadcast(); }
      if (latest !== addonNoticed) {
        addonNoticed = latest;
        notify("Everloot addon update", `${latest} is out (you run ${installed}). Open the Addon page to update.`, "addon");
      }
    } catch { /* offline; the Addon page will say so */ }
  };
  /**
   * Both release checks; at start, after the first Start, every hour and when the window is opened
   * (the release list is cached for ten minutes). The installer that just updated the app is still
   * running at the first start and cannot be deleted then, so the prune runs here again, though not
   * while a download is writing its `.part` file.
   */
  const checkReleases = () => {
    if (!settings.consentedAt) return;
    void addonUpdateNotice();
    void desktopUpdateLine();
    if (updateProgress.stage !== "downloading") pruneInstallers(join(data, "updates"), app.getVersion());
  };

  const releases = cached(10 * 60 * 1000, () => fetchReleases(fetch, `everloot-desktop/${app.getVersion()}`));
  const knownRealms = cached(10 * 60 * 1000, () => listRealms(settings.endpoint), () => settings.endpoint);
  const changes = cached(15 * 60 * 1000, () => fetchChanges(settings.endpoint), () => settings.endpoint);

  const applyLoginItem = () => {
    const options = loginItemOptions(process.platform, settings.launchAtLogin, process.env.PORTABLE_EXECUTABLE_FILE);
    if (options) app.setLoginItemSettings(options);
  };

  const show = (page?: string) => {
    checkReleases();
    if (!win) createWindow();
    else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    if (page && win) {
      const w = win;
      if (w.webContents.isLoading()) w.webContents.once("did-finish-load", () => w.webContents.send("navigate", page));
      else w.webContents.send("navigate", page);
    }
  };

  const windowPath = join(data, "window.json");
  const pagePath = join(__dirname, "renderer", "index.html");
  function createWindow(): void {
    const bounds = fitWindow(readWindowState(windowPath), screen.getAllDisplays().map((d) => d.workArea));
    win = new BrowserWindow({
      ...bounds, minWidth: 760, minHeight: 540,
      title: "Everloot",
      backgroundColor: "#0E0F0D",
      show: false,
      autoHideMenuBar: true,
      webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    win.loadFile(pagePath);
    win.once("ready-to-show", () => { win?.show(); });
    // The size and place come back next time; written a moment after the last drag, and on close.
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    const remember = () => { if (!wiped && win && !win.isDestroyed() && !win.isMinimized() && !win.isMaximized() && !win.isFullScreen()) { try { writeWindowState(windowPath, win.getBounds()); } catch { /* read-only data folder; nothing to remember */ } } };
    const rememberSoon = () => { if (saveTimer) clearTimeout(saveTimer); saveTimer = setTimeout(remember, 500); };
    win.on("resize", rememberSoon);
    win.on("move", rememberSoon);
    // Close keeps the app in the tray; Quit in the tray menu ends it.
    win.on("close", (e) => { if (saveTimer) clearTimeout(saveTimer); remember(); if (!quitting) { e.preventDefault(); win?.hide(); } });
    // Windows sign-out, restart or shutdown: let the window close instead of holding the session up.
    win.on("query-session-end", () => { quitting = true; });
    win.on("session-end", () => { quitting = true; });
    win.on("closed", () => { win = null; });
    win.webContents.setWindowOpenHandler(({ url }) => { if (allowedExternal(url)) void shell.openExternal(url); return { action: "deny" }; });
    win.webContents.on("will-navigate", (e) => e.preventDefault());
  }

  const pick = async (options: Electron.OpenDialogOptions) => {
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return r.canceled ? null : r.filePaths[0] ?? null;
  };

  /** Every call from the page goes through here: only the bundled page, at the top of the window, is answered. */
  const handle = (channel: string, listener: Parameters<typeof ipcMain.handle>[1]) =>
    ipcMain.handle(channel, (e, ...args) => {
      if (!fromAppPage(e.senderFrame, pagePath)) throw new Error(`${channel} is only answered for the app's own page`);
      return listener(e, ...args);
    });

  handle("state", () => appState());
  /** The settings the engine reads at start; a change to any of them restarts it, anything else does not. */
  const engineInputs = (s: Settings) => JSON.stringify([s.gameFolder, s.endpoint, s.upload, s.prices, s.ask, s.consentedAt]);
  handle("saveSettings", (_e, patch: unknown) => {
    if (wiped) throw new Error("The data folder was emptied; the app starts over in a moment.");
    const before = settings;
    const next = mergeSettings(settings, patch);
    // Written first: a save that fails (data folder read-only or full) changes nothing and the page hears why.
    saveSettings(settingsPath, next);
    settings = next;
    applyLoginItem();
    if (!before.consentedAt && settings.consentedAt) checkReleases();
    if ((!before.consentedAt && settings.consentedAt) || before.gameFolder !== settings.gameFolder) void builds.tick();
    if (engineInputs(before) !== engineInputs(settings)) engine.start(settings);
    else if (JSON.stringify(before.market.realms) !== JSON.stringify(settings.market.realms) && settings.prices) void engine.runNow("prices");
    else broadcast();
    return appState();
  });
  handle("detectGameFolders", () => detectGameFolders(candidateRoots({ platform: process.platform, env: process.env, home: homedir() }), realFs));
  handle("pickGameFolder", async () => { const p = await pick({ title: "Pick the game folder that holds WTF", properties: ["openDirectory"] }); return p && resolvePickedFolder(p, realFs); });
  handle("pickTokenFile", () => pick({ title: "Pick the file that holds your MCP token", properties: ["openFile"] }));
  let readingCombatLog = false;
  handle("importCombatLog", async (_e, playerGuid: unknown, source: unknown = "file"): Promise<CombatImportReceipt | null> => {
    if (wiped || readingCombatLog) return null;
    if (playerGuid !== undefined && !isCombatLogPlayerGuid(playerGuid)) throw new Error("Enter your character GUID from World of Warcraft.");
    if (source !== "latest" && source !== "file") throw new Error("Choose how to open a combat log.");
    readingCombatLog = true;
    try {
      const { endpoint, gameFolder } = settings;
      const key = accountKeyForSite(data, endpoint);
      const current = () => Boolean(!wiped && settings.consentedAt && settings.upload && !engine.snapshot().paused &&
        settings.endpoint === endpoint && settings.gameFolder === gameFolder && accountKeyForSite(data, endpoint) === key);
      const logs = gameFolder && join(gameFolder, "Logs");
      const defaultPath = logs && existsSync(logs) ? logs : undefined;
      if (source === "latest" && !gameFolder) throw new Error("Choose your game folder in Settings, or open a combat log file manually.");
      const file = source === "latest" && gameFolder ? await latestCombatLog(gameFolder) : await pick({ title: "Open a Forever combat log", properties: ["openFile"], defaultPath,
        filters: [{ name: "WoW combat logs", extensions: ["txt"] }] });
      if (source === "latest" && !file) throw new Error("No game-written combat log was found in your WoW folder. Record a fight first.");
      if (!file || wiped) return null;
      const { report: imported, playerGuid: selected } = await readCombatLog(file, playerGuid);
      if (imported.status !== "ready" || !selected) return { report: imported };
      const files = engine.snapshot().files;
      await readyFacts(files);
      if (wiped) return null;
      const captures = files.flatMap(file => {
        try { return [saveFacts(file)]; } catch { return []; }
      });
      const report = attachDungeonRuns(imported, selected, captures.flatMap(facts => facts.dungeonRecordings));
      const entries = ownerCombatEntries(report);
      if (!entries.length || !key || !current()) return { report };
      const guid = selected.toUpperCase();
      const identities = captures.flatMap(facts => facts.combatHistory.filter(row => row.guid === guid).map(row => row.identity));
      if (!identities.length) return { report, sync: { status: "unlinked", stored: 0 } };
      for (const identity of identities) {
        const sync = await sendCombatHistory(identity, entries, { endpoint, key, current });
        if (sync.status !== "unavailable") return { report, sync };
      }
      return { report, sync: { status: "unavailable", stored: 0 } };
    } finally { readingCombatLog = false; }
  });
  let runningSimulation = false;
  handle("runSimulation", async (_e, profile: unknown, assumptions: unknown): Promise<SimulationResult | null> => {
    if (wiped || runningSimulation) return null;
    if (process.platform !== "win32" || process.arch !== "x64") throw new Error("This local benchmark requires Windows x64.");
    if (typeof profile !== "string" || profile.length > 65_536) throw new Error("Paste a valid Everloot simulation profile.");
    buildSimulationRequest(profile, assumptions);
    runningSimulation = true;
    try {
      const executable = await pick({ title: "Choose the verified WoWSims CLI", properties: ["openFile"],
        filters: [{ name: "Windows executable", extensions: ["exe"] }] });
      return executable && !wiped ? await runLocalSimulation(profile, executable, assumptions) : null;
    } finally { runningSimulation = false; }
  });
  handle("runNow", (_e, job: unknown) => { if (JOBS.includes(job as Job)) return engine.runNow(job as Job); });
  handle("setPaused", (_e, paused: unknown) => engine.setPaused(paused === true));
  handle("openDataFolder", () => shell.openPath(data).then(() => undefined));
  handle("dataUsage", (): DataUsage => {
    const usage = dataUsage(data);
    return { ...usage, notice: !settings.dataNoticeDismissed && usage.total > DATA_NOTICE_BYTES };
  });
  // The portable exe runs from a temporary copy that is removed when it quits, so it starts again from the exe the player opened.
  const relaunch = () => {
    const portable = process.env.PORTABLE_EXECUTABLE_FILE;
    app.relaunch(portable ? { execPath: portable, args: [] } : undefined);
    app.exit(0);
  };
  /**
   * Delete my local data, once the window's dialog has asked. Refused while something is writing to the
   * folder; otherwise the jobs, watchers and builds timer stop, the folder is emptied and the app starts
   * over on its welcome screen. Starting over clears what the running app holds in memory (upload
   * receipts, chat, the key) in one step, so none of it can be written back. Returns the entries that
   * could not be deleted; the app then stays open so the player can close what holds them and try again.
   */
  handle("deleteLocalData", () => {
    const e = engine.snapshot();
    const running = JOBS.filter((j) => e.jobs[j].state === "running").map((j) => ({ upload: "upload", prices: "price refresh", ask: "/ask answer" })[j]);
    if (running.length) throw new Error(`Wait for the ${running.join(" and the ")} to finish, then try again.`);
    if (chat.info().busy) throw new Error("Wait for Chat to finish its answer, or stop it, then try again.");
    if (updateProgress.stage === "downloading") throw new Error("Wait for the update download to finish, then try again.");
    if (builds.status().state === "running") throw new Error("Wait for the saved builds to finish syncing, then try again.");
    connecting?.abort();
    builds.stop();
    engine.stop();
    wiped = true;
    let left: string[];
    try { left = deleteLocalData(data, settings.gameFolder); } catch (err) {
      // Refused before anything was deleted: the app carries on as it was.
      wiped = false;
      engine.start(settings);
      builds.start();
      throw err;
    }
    if (left.length === 0) relaunch();
    return left;
  });
  handle("relaunch", () => { if (wiped) relaunch(); });
  handle("openAddonsFolder", () => { const dir = addonsDir(); return dir && existsSync(dir) ? shell.openPath(dir).then(() => undefined) : undefined; });
  handle("openConfig", () => {
    const config = join(data, "config.json");
    // A starter file with no providers, so the editor opens on the documented shape.
    if (!existsSync(config)) writeFileSync(config, JSON.stringify({ providers: [] }, null, 2) + "\n");
    return shell.openPath(config).then(() => undefined);
  });
  handle("openExternal", (_e, url: unknown) => {
    if (typeof url !== "string" || !allowedExternal(url)) return false;
    void shell.openExternal(url);
    return true;
  });
  // A check from Settings also refreshes the sidebar's update button.
  const messageBox = (options: Electron.MessageBoxOptions) => (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
  // Windows installs download the update here, checked against SHA256SUMS, and install it on restart.
  handle("updateDownload", async () => {
    if (!update?.newer || !update.installable || updateProgress.stage === "downloading") return;
    updateProgress = { stage: "downloading", percent: 0, error: null };
    broadcast();
    try {
      // The offer may have sat in the tray for days. Skip superseded releases before downloading.
      const u = await checkForUpdates(app.getVersion(), fetch, process.platform, Boolean(process.env.PORTABLE_EXECUTABLE_FILE));
      update = u.latest ? u : null;
      if (!u.newer || !u.installable || !u.downloadUrl || !u.sumsUrl) {
        downloaded = null;
        updateProgress = { stage: "idle", percent: 0, error: null };
        broadcast();
        return;
      }
      if (downloaded?.version === u.latest) { updateProgress = { stage: "ready", percent: 100, error: null }; broadcast(); return; }
      downloaded = null;
      broadcast();
      const path = await downloadUpdate({ url: u.downloadUrl, sumsUrl: u.sumsUrl, version: u.latest ?? undefined, dir: join(data, "updates"), onProgress: (percent) => { updateProgress = { stage: "downloading", percent, error: null }; broadcast(); } });
      downloaded = { path, version: u.latest! };
      updateProgress = { stage: "ready", percent: 100, error: null };
    } catch (err) {
      updateProgress = { stage: "failed", percent: 0, error: err instanceof Error ? err.message : String(err) };
    }
    broadcast();
  });
  // The window's own dialog has asked already. Restart waits for a running upload or price refresh to finish, then hands over to the installer.
  handle("updateRestart", async () => {
    if (!downloaded || updateProgress.stage !== "ready") return false;
    // A newer release may have appeared while this verified installer waited for a restart.
    try {
      const u = await checkForUpdates(app.getVersion(), fetch, process.platform, Boolean(process.env.PORTABLE_EXECUTABLE_FILE));
      update = u.latest ? u : null;
      if (!u.newer || !u.installable || u.latest !== downloaded.version) {
        downloaded = null;
        updateProgress = { stage: "idle", percent: 0, error: null };
        broadcast();
        return false;
      }
    } catch (err) {
      updateProgress = { stage: "failed", percent: 0, error: err instanceof Error ? err.message : String(err) };
      broadcast();
      return false;
    }
    for (let i = 0; i < 120 && JOBS.some((j) => engine.snapshot().jobs[j].state === "running"); i++) await new Promise((r) => setTimeout(r, 500));
    // The app quits only once the installer has started; if it cannot start, the app stays open and says so.
    recordAttempt(join(data, "updates"), downloaded.version);
    try {
      await runInstaller(downloaded.path);
    } catch (err) {
      forgetAttempt(join(data, "updates"));
      downloaded = null;
      updateProgress = { stage: "failed", percent: 0, error: `the installer did not start (${err instanceof Error ? err.message : String(err)})` };
      broadcast();
      return false;
    }
    quitting = true;
    app.quit();
    return true;
  });
  // The bug report opens the site's report form (no account) or GitHub's form with the version and the page's
  // diagnostics filled in, or copies the diagnostics.
  handle("reportBug", async (_e, diag: unknown) => {
    const text = typeof diag === "string" ? reportDiagnostics(diag) : "";
    const version = `Everloot Desktop App ${app.getVersion()} (${process.platform})`;
    const answer = await messageBox({
      type: "info",
      buttons: ["Report on everloot.app", "Open the report on GitHub", "Copy diagnostics", "Cancel"],
      defaultId: 0,
      cancelId: 3,
      title: "Report a bug",
      message: "Report a bug in Everloot",
      detail: "Report on everloot.app opens the site's short form with the app version filled in; no account needed, and it becomes a public issue the team works from. Open the report on GitHub opens a bug report with the version and these diagnostics filled in: your settings (where the token file is, never the token), the files watched, each job's last state and the last log lines, with your user folder hidden; you read and edit it before sending, and it needs a GitHub account. Or copy the diagnostics and paste them into either form, or a Discord #help post with the Bug tag.",
    });
    if (answer.response === 2) { clipboard.writeText(text); return "copied"; }
    if (answer.response === 0) {
      void shell.openExternal(`https://everloot.app/report?${new URLSearchParams({ area: "desktop", page: version })}`);
      return "opened";
    }
    if (answer.response !== 1) return null;
    const q = new URLSearchParams({ template: "bug-report.yml", labels: "bug,desktop", part: "Desktop App", page: version, diagnostics: text });
    void shell.openExternal(`https://github.com/Everloot/everloot/issues/new?${q}`);
    return "opened";
  });
  handle("accountSignIn", async (_e, key: unknown) => {
    if (typeof key !== "string") throw new Error("Paste the key first.");
    await signIn(data, settings.endpoint, key);
    void builds.signedIn();
    return appState();
  });
  // Browser sign-in: one at a time; a second press stops the first. The key it brings is checked and kept
  // the same way as a pasted one, then the window comes back to the front.
  let connecting: AbortController | null = null;
  handle("accountConnect", async () => {
    connecting?.abort();
    const mine = new AbortController();
    connecting = mine;
    const endpoint = settings.endpoint;
    try {
      const key = await connectInBrowser(endpoint, (url) => {
        if (allowedExternal(url) || new URL(url).origin === new URL(endpoint).origin) void shell.openExternal(url);
      }, undefined, mine.signal);
      await signIn(data, endpoint, key);
      void builds.signedIn();
      if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
      return appState();
    } finally {
      if (connecting === mine) connecting = null;
    }
  });
  handle("accountConnectCancel", () => { connecting?.abort(); });
  handle("accountSignOut", () => {
    signOut(data);
    builds.signedOut();
    return appState();
  });
  handle("checkForUpdates", async () => {
    const check = await checkForUpdates(app.getVersion(), fetch, process.platform, Boolean(process.env.PORTABLE_EXECUTABLE_FILE));
    update = check.latest ? check : null;
    broadcast();
    return check;
  });

  handle("uploadInfo", async () => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    return summarizeFiles(files, join(data, "sent.json"), settings.endpoint);
  });
  handle("backups", () => listBackups(data));
  handle("openBackupsFolder", () => { const dir = join(data, "backups"); return existsSync(dir) ? shell.openPath(dir).then(() => undefined) : undefined; });
  handle("restoreBackup", async (_e, file: unknown) => {
    if (typeof file !== "string") throw new Error("Not a backup");
    const entry = listBackups(data).find((b) => b.file === file);
    if (!entry) throw new Error("That backup is gone");
    // The game rewrites the file when it logs out or exits; a check that cannot answer still leaves the choice to the player.
    const running = await gameRunning();
    if (running) throw new Error("Close World of Warcraft first, then restore.");
    const options: Electron.MessageBoxOptions = {
      type: "warning", buttons: ["Restore", "Cancel"], defaultId: 1, cancelId: 1,
      title: "Restore a backup",
      message: `Put the ${entry.account} save file back to ${new Date(entry.at).toLocaleString()}?`,
      detail: `${running === null ? "The app could not check whether World of Warcraft is running. Close it first" : "Keep the game closed until this is done"}: the game rewrites the file when it exits and would undo the restore. The file as it is now is backed up first, so you can go back.`,
    };
    const r = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    if (r.response !== 0) return null;
    return restoreBackup(file, data, engine.snapshot().files);
  });
  handle("marketInfo", async (): Promise<MarketInfo> => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    const scans = newestScans(allScans());
    const dir = addonsDir();
    const inGame = dir ? readPricesFile(dir)?.realms ?? null : null;
    const own = ownRealms(files);
    const suggested = suggestedRealms(characterRealms(files), own, settings.market.realms, settings.market.dismissed);
    const base = { own, followed: settings.market.realms, suggested, last: jobs.lastMarket(), scans, inGame };
    try {
      const k = await knownRealms();
      return { ...base, known: k.realms, dataAsOf: k.dataAsOf, error: null };
    } catch (err) {
      return { ...base, known: [], dataAsOf: null, error: err instanceof Error ? err.message : String(err) };
    }
  });
  handle("marketLookup", (_e, text: unknown): PriceLookup => {
    const itemId = typeof text === "string" ? itemIdFrom(text.slice(0, 500)) : null;
    if (itemId === null) return { itemId, rows: [], note: "Give an item id, or paste an item link from game chat." };
    const dir = addonsDir();
    const file = dir ? readPricesFile(dir) : null;
    if (!file) return { itemId, rows: [], note: "No prices file in the game yet. Turn on Market prices and press Refresh now." };
    const rows = priceRows(file, itemId).map(({ realm, house, dataAsOf, market, min, historical, quantity, day, reporters }) => ({ realm, house, dataAsOf, market, min, historical, quantity, day, reporters }));
    return { itemId, rows, note: rows.length ? null : "This item is not in the game's price file. Each realm's file keeps the 2,000 items with the most units listed, so a public price may still be on the website; a day is public once three reporters scanned it." };
  });
  handle("askInfo", async (): Promise<AskInfo> => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    const pending = files.map((file) => {
      try { return { file, asks: saveFacts(file).asks }; } catch { return { file, asks: [] }; }
    });
    let providers: string[] = [], providerError: string | null = null;
    try { providers = loadProviders(join(data, "config.json")).map((p) => p.name); }
    catch (err) { providerError = err instanceof Error ? err.message : String(err); }
    return { pending, answers: jobs.answerStore.list().slice().reverse(), providers, providerError };
  });
  handle("addonInfo", async (): Promise<AddonInfo> => {
    const dir = addonsDir();
    const local = { addonsDir: dir, installed: dir ? installedAddonVersion(dir) : null, slots: dir ? slotAddons(dir) : { prices: false, answers: false, builds: false } };
    try {
      const latest = newestAddonRelease(await releases());
      return { ...local, latest, newer: Boolean(latest && local.installed && compareVersions(latest.version, local.installed) > 0), error: null };
    } catch (err) { return { ...local, latest: null, newer: false, error: err instanceof Error ? err.message : String(err) }; }
  });
  handle("buildsSync", async () => { await builds.sync(); return appState(); });
  handle("installAddon", async (_e, version: unknown) => {
    const dir = addonsDir();
    if (!dir) throw new Error("Pick the game folder first");
    if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Not a version");
    const result = await installAddonOnce(version, dir);
    if (addonUpdate && compareVersions(version, addonUpdate) >= 0) { addonUpdate = null; broadcast(); }
    return result;
  });
  // The setup screen, before Start saves a folder: whether the picked folder has the addon (read from disk, nothing is
  // fetched until the player presses Install), and its Install button, the same checksum-checked install as the Addon page.
  const pickedAddonsDir = (folder: unknown) => {
    if (settings.consentedAt || typeof folder !== "string" || !realFs.isDir(folder)) throw new Error("Pick the game folder first");
    return join(folder, "Interface", "AddOns");
  };
  handle("setupAddon", (_e, folder: unknown) => installedAddonVersion(pickedAddonsDir(folder)));
  handle("setupInstallAddon", async (_e, folder: unknown) => {
    const dir = pickedAddonsDir(folder);
    const latest = newestAddonRelease(await releases());
    if (!latest) throw new Error("No addon release was found. Install it later on the Addon page.");
    return installAddon({ version: latest.version, endpoint: settings.endpoint, addonsDir: dir });
  });
  handle("changes", () => changes());
  handle("reportsInfo", async (_e, query: ReportQuery) => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    let unreadable = 0;
    const indexes = files.flatMap(file => {
      try { return [{ account: accountOf(file), index: saveFacts(file).reports }]; }
      catch { unreadable++; return []; }
    });
    return { ...reportAt(indexes, query), unreadable };
  });
  handle("charactersInfo", async () => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    return charactersFromFiles(files);
  });

  handle("exportCooldownReport", async () => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    const report = cooldownReport(files.flatMap((file) => {
      try {
        const before = statSync(file);
        const characters = saveFacts(file).cooldowns;
        const after = statSync(file);
        return before.mtimeMs === after.mtimeMs && before.size === after.size
          ? [{ savedAt: Math.floor(after.mtimeMs / 1_000), characters }] : [];
      } catch { return []; }
    }), Math.floor(Date.now() / 1_000));
    if (!report.characters.length) throw new Error("No cooldowns to export. Open a profession in game, then log out or reload to save its report.");
    const options = {
      title: "Export cooldown report for iPhone",
      defaultPath: "everloot-cooldowns.json",
      filters: [{ name: "Cooldown report", extensions: ["json"] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return false;
    writeCooldownReport(result.filePath, report);
    return true;
  });

  handle("exportAuctionLedger", async () => {
    const files = engine.snapshot().files;
    await readyFacts(files);
    const report = auctionLedgerFromFiles(files, Math.floor(Date.now() / 1_000));
    if (!report.characters.length) throw new Error("No confirmed Auction House transactions to export. Log out or reload in game to refresh your local save.");
    const text = encodeAuctionLedgerReport(report);
    const options = {
      title: "Export Auction House ledger for iPhone",
      defaultPath: "everloot-auction-ledger.json",
      filters: [{ name: "Auction House ledger", extensions: ["json"] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return false;
    writePrivateReport(result.filePath, text);
    return true;
  });

  handle("chatInfo", () => chat.info());
  handle("chatSend", (e, text: unknown, characterId?: unknown) => (typeof text === "string" ? chat.send(text, (p) => {
    if (!e.sender.isDestroyed()) e.sender.send("chatProgress", p);
  }, typeof characterId === "string" ? characterId : undefined) : chat.info()));
  handle("chatClear", () => chat.clear());
  handle("chatStop", () => chat.stop());
  handle("chatSetProvider", (_e, raw: unknown) => {
    const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!presetFor(String(c.kind))) throw new Error("Pick a provider");
    const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 2000) : undefined);
    return chat.setProvider({ kind: c.kind as ProviderKind, key: str(c.key), model: str(c.model), baseUrl: str(c.baseUrl) });
  });
  handle("chatRemoveProvider", (_e, kind: unknown) => chat.removeProvider(presetFor(String(kind)) ? (kind as ProviderKind) : undefined));
  handle("chatUseModel", (_e, kind: unknown, model: unknown) => {
    if (!presetFor(String(kind)) || typeof model !== "string") throw new Error("Pick a model");
    return chat.useModel(kind as ProviderKind, model.slice(0, 200));
  });
  handle("chatModels", (_e, kind: unknown) => (presetFor(String(kind)) ? chat.models(kind as ProviderKind) : null));


  // A stray rejection or exception becomes a line on the Log page instead of Electron's dialog; the jobs keep running.
  // Logging re-runs the engine listeners (broadcast, tray); if the error came from one of them, the handler must not throw too.
  const describe = (err: unknown) => (err instanceof Error ? err.stack ?? err.message : String(err));
  const note = (what: string, err: unknown) => { console.error(err); try { engine.log("error", `${what}: ${describe(err)}`); } catch { /* already on the console */ } };
  process.on("unhandledRejection", (err) => note("Unhandled rejection", err));
  process.on("uncaughtException", (err) => note("Uncaught exception", err));

  app.on("second-instance", () => show());
  app.on("activate", () => show());
  app.on("before-quit", () => { quitting = true; });
  app.on("window-all-closed", () => { /* stay in the tray */ });

  void app.whenReady().then(() => {
    // The page asks for no camera, microphone, location or web notifications; it only copies text.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(allowedPermission(permission)));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowedPermission(permission));
    tray = createTray(join(__dirname, process.platform === "darwin" ? "trayTemplate.png" : "tray.png"), {
      show, runNow: (job) => void engine.runNow(job), setPaused: (p) => engine.setPaused(p), openExternal: (url) => { if (allowedExternal(url)) void shell.openExternal(url); }, quit: () => { quitting = true; app.quit(); },
    });
    const startupLoginItem = startupLoginItemOptions(process.platform, settings.launchAtLogin, process.env.PORTABLE_EXECUTABLE_FILE);
    if (startupLoginItem) app.setLoginItemSettings(startupLoginItem);
    // The installer that brought this version, and older ones, are no longer needed.
    pruneInstallers(join(data, "updates"), app.getVersion());
    // An installer that ran but left this version in place: said once, and the update row offers it again.
    const missed = failedAttempt(join(data, "updates"), app.getVersion());
    if (missed) {
      updateProgress = { stage: "failed", percent: 0, error: `the installer for ${missed} ran, but ${app.getVersion()} is still installed. Try again, or download it from the release page` };
      engine.log("error", `The update to ${missed} did not install; ${app.getVersion()} is still installed.`);
    }
    engine.start(settings);
    // A laptop that slept through the last retry would otherwise wait for the next logout.
    powerMonitor.on("resume", () => engine.recover());
    // So would a Wi-Fi drop at logout that comes back without a sleep.
    onReconnect(() => net.isOnline(), () => engine.recover());
    // Windows passes the login item's args; macOS does not, but says whether this launch came from login.
    const hidden = process.argv.includes("--hidden") || (process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAtLogin);
    if (!settings.consentedAt || !(hidden && settings.startInTray)) createWindow();
    broadcast();
    checkReleases();
    // The app sits in the tray for weeks; look again every hour, so a release shows up the same day.
    setInterval(checkReleases, 60 * 60 * 1000);
    // Saved builds once at start, then every 15 minutes; each turn does nothing without a key.
    void builds.tick();
    builds.start();
  });
}
