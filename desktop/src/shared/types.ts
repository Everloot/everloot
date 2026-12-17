/** Shapes shared by the Node side and the page. No Node or Electron imports here. */
import type { ModelChoice, ProviderChoice, ProviderInUse, ProviderKind } from "./providers";

export type Job = "upload" | "prices" | "ask";
export const JOBS: Job[] = ["upload", "prices", "ask"];

export interface Settings {
  /** The product folder (the one holding WTF/), or null before setup. */
  gameFolder: string | null;
  /** The folder the player chose to keep when the page suggested WoW: Forever's folder instead; null otherwise. */
  keptGameFolder: string | null;
  endpoint: string;
  upload: boolean;
  prices: boolean;
  /** Census counts go with the uploads: race, class, level and faction of players seen, never names. */
  census: boolean;
  /** Player pages go with the uploads: the name, realm, race, class, level and guild of the players seen. Off by default. */
  players: boolean;
  ask: { enabled: boolean; mcpUrl: string; tokenFile: string | null };
  /**
   * `realms`: realms to keep prices for beyond the ones in the player's own scans (TSM-style realm picks).
   * `dismissed`: realms of the player's characters the Market page already suggested and the player answered
   * (Follow or Not now), so they are not suggested again. Character realms are never fetched on their own.
   */
  market: { realms: string[]; dismissed: string[] };
  /** ISO time the player pressed Start on the welcome screen; null until then. Nothing runs before. */
  consentedAt: string | null;
  launchAtLogin: boolean;
  startInTray: boolean;
  /** The player closed the Overview's note that the data folder has grown past DATA_NOTICE_BYTES; it is not shown again. */
  dataNoticeDismissed: boolean;
  /** Install a newer addon release on its own, into a game folder that already has the addon. On by default. */
  autoUpdateAddon: boolean;
}

export type JobState = "off" | "idle" | "running" | "ok" | "error";
export interface JobStatus {
  state: JobState;
  message: string;
  at: string | null;
  /** Last completed success for this game folder and site in the current app session. */
  lastSuccessAt?: string;
}
export interface LogLine { at: string; level: "info" | "error"; text: string }

export interface EngineState {
  files: string[];
  jobs: Record<Job, JobStatus>;
  log: LogLine[];
  paused: boolean;
}

/** `files` counts accounts with an Everloot.lua; `hasAccounts` says WTF/Account exists at all. */
export interface GameFolderCandidate { folder: string; product: string; files: number; hasAccounts: boolean }

/** One change a release lists; author and pull request when GitHub generated the line. */
export interface ReleaseNote { text: string; author: string | null; pr: number | null }
export interface UpdateCheck {
  current: string;
  latest: string | null;
  /** The release page. */
  url: string | null;
  newer: boolean;
  /** What the newest release lists as changed. */
  notes: ReleaseNote[];
  /** This system's installer from that release; null when it has none. */
  downloadUrl: string | null;
  publishedAt: string | null;
  /** The release's SHA256SUMS, which an in-app download is checked against. */
  sumsUrl: string | null;
  /** Whether this install can download the update and install it on restart (the Windows installer only). */
  installable: boolean;
}
/** The in-app update download: idle until asked, then downloading, then ready to restart, or failed with why. */
export interface UpdateProgress { stage: "idle" | "downloading" | "ready" | "failed"; percent: number; error: string | null }

/** One dated copy of an account's Everloot.lua in the data folder, kept after each upload. */
export interface BackupInfo { file: string; account: string; at: string; bytes: number }

/** The parts of the data folder, as Settings breaks them down. */
export type DataPart = "backups" | "updates" | "chat" | "uploads" | "settings" | "other";
/** The data folder's size in bytes, in total and per part; `notice` is set once it passes the Overview's threshold. */
export interface DataUsage { total: number; parts: Record<DataPart, number>; notice: boolean }

/** What one account's Everloot.lua holds, for the Upload page. Nothing here leaves the machine. */
export interface FileSummary {
  file: string;
  ok: boolean;
  error: string | null;
  addonVersion: string | null;
  clientBuild: string | null;
  writtenAt: string | null;
  bytes: number;
  /** Records per kind, most first. */
  kinds: { kind: string; count: number }[];
  records: number;
  /** Events the site has confirmed from this install (sent.json). */
  confirmed: number;
  pendingAsks: number;
  scanRealms: string[];
  /** The player's last full scan per realm, newest first. */
  scans: ScanAge[];
}

export interface ScanAge { realm: string; at: string | null }

/** One auction house of one realm the last refresh wrote: each house is its own market. */
export interface RealmSummary { realm: string; house: string; items: number; dataAsOf: string | null; source: "scan" | "followed" }
export interface MarketInfo {
  /** Realms named in the player's own scans. */
  own: string[];
  followed: string[];
  /**
   * Realms of the player's own characters (from the addon's rows) to offer as a one-click follow: not scanned,
   * not followed, not dismissed. Read on this computer; nothing is fetched for them until the player follows.
   */
  suggested: string[];
  /** Realms the site has public values for, when it answered. */
  known: string[];
  dataAsOf: string | null;
  /** What the last refresh wrote into the game. */
  last: RealmSummary[];
  /** The player's last full scan per realm across every account file, newest first. */
  scans: ScanAge[];
  error: string | null;
  /**
   * What the EverlootPrices file in the game holds now, per realm and house; null when there is no file. `house` is null
   * for a block from an older file keyed by realm alone: its values may mix both factions, and the addon no longer shows them.
   */
  inGame: { realm: string; house: string | null; dataAsOf: string | null; items: number }[] | null;
}
/** One item's price in each house of each realm in the game's prices file, as the tooltip shows it. */
export interface PriceLookup {
  itemId: number | null;
  /** `house` is null for an older file's realm-only block: its values may mix both factions. */
  rows: { realm: string; house: string | null; dataAsOf: string | null; market: number | null; min: number; historical: number; quantity: number; day: string; reporters: number }[];
  /** Why there is nothing to show, in a sentence; null with rows. */
  note: string | null;
}

export interface Ask { id: string; question: string; askedAt: string }
export interface Answer { id: string; answer: string; source: string; answeredAt: string }
export interface AskInfo {
  pending: { file: string; asks: Ask[] }[];
  answers: Answer[];
  /** Provider names from config.json, in order; empty means plain search. */
  providers: string[];
  providerError: string | null;
}

export interface AddonInfo {
  addonsDir: string | null;
  installed: string | null;
  latest: { version: string; url: string } | null;
  /** The latest release is newer than what is installed; false for a nightly ahead of it. */
  newer: boolean;
  slots: { prices: boolean; answers: boolean; builds: boolean };
  error: string | null;
}

export interface ChangeItem { title: string; link: string; date: string | null; summary: string }

/** One tool call the agent made while answering. */
export interface ChatStep { tool: string; input: string; chars: number }
/** The assistant's text when the tools had nothing and no model answered on its own. */
export const NO_SOURCED_ANSWER = "No sourced answer found in Everloot's data for that.";

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  at: string;
  /** The model that wrote an assistant message; null for plain search. */
  model: string | null;
  sources: string[];
  steps: ChatStep[];
  /** This exchange stays on this computer and is excluded from provider history. */
  localOnly?: boolean;
  /** The player pressed Stop while it was written: the text is what had arrived. */
  stopped?: boolean;
}
export interface ChatInfo {
  messages: ChatMessage[];
  /** "<provider>:<model> with tools", or "plain search" with no provider. */
  mode: string;
  /** The MCP endpoint in use and whether a token is set (the public one is rate limited per IP). */
  mcpUrl: string;
  withToken: boolean;
  /** The public MCP target is actually using the account key for its checked origin. */
  withAccountKey: boolean;
  /** The provider saved from the Chat page, if config.json still names it; null when none or hand-written only. */
  provider: ProviderInUse | null;
  /** Every provider saved from the Chat page, with a key where it needs one; the model menu lists their models. */
  providers: ProviderInUse[];
  busy: boolean;
  error: string | null;
}
/** The answer being written: the model's text so far in this round and the tool it is running, if any. */
export interface ChatProgress { text: string; tool: string | null }

/** One of the player's own characters, from the save file. Never uploaded from here. */
export interface MoneyRow {
  at: string;
  category: string;
  copper: number;
  direction: "in" | "out";
}
export interface MoneyDay {
  /** UTC day, YYYY-MM-DD. */
  date: string;
  earned: number;
  spent: number;
}
export interface CharacterRow {
  /**
   * Which character the row is: "key:" and the local roster key when the file's roster names it once, else "install:"
   * with the install id, name and realm. Two characters with one name and realm stay two rows; the name and realm are labels.
   */
  id: string;
  character: string;
  realm: string;
  /** Local roster and stock, from the exact roster key in this account file. */
  details?: CharacterDetails;
  progression?: { titles: number | null; missingTitles: number | null; lockouts: LockoutRow[]; lockoutsCapturedAt?: string };
  /** Copper, latest snapshot. */
  gold: number | null;
  peakGold: number | null;
  /** Copper by category, from the file's local ledger and the money events from before it (shared/ledger.ts names the categories). */
  spent: Record<string, number>;
  earned: Record<string, number>;
  /** Dated gold snapshots in time order, thinned to at most sixty points for a sparkline. */
  history: { at: string; copper: number }[];
  /** Money events from today and the six UTC days before it, the Gold tab's "7 days". */
  week: { earned: number; spent: number };
  /** The last thirty UTC days of money events, oldest first. */
  days: MoneyDay[];
  /** The newest money events, at most twelve. */
  receipts: MoneyRow[];
}
export interface CharacterDetails {
  className: string;
  race: string;
  faction: string;
  level: number | null;
  xp: number | null;
  xpMax: number | null;
  rested: number | null;
  itemLevel: number | null;
  itemLevelSource: "equipped" | "occupied" | null;
  equipmentCondition?: CharacterEquipmentCondition;
  fireResistance?: { value: number; capturedAt: string };
  onyxia?: import("../../../companion/src/bridge/raid-readiness").OnyxiaObservation & { capturedAt: string };
  questLog?: CharacterQuestLog;
  seenAt: string | null;
  statsAt: string | null;
  stats: Record<string, number>;
  professions: { name: string; rank: number; maxRank: number }[] | null;
  inventory: { location: "bags" | "bank"; capturedAt: string; distinctItems: number; totalItems: number }[];
}

export interface CharacterQuestLog {
  capturedAt: string;
  complete: boolean;
  quests: { id: number; title: string; ready?: boolean; objectives?: { text: string; have?: number; need?: number; finished: boolean }[] }[];
}

export interface CharacterEquipmentCondition {
  capturedAt: string;
  /** All twenty observed slots. A slot without an item ID was empty at capture. */
  slots: { slot: number; itemId?: number; current?: number; maximum?: number }[];
}
/**
 * Progress rows carry an opaque per-install key instead of a name (intake.ts CHARACTER_KEY). The addon records titles
 * and raid lockouts; gear, talents, professions, achievements, reputations and quests come from Blizzard's API on
 * everloot.app instead (docs/design/specs/2026-11-17-blizzard-api-first.md), so this page no longer reads them.
 */
export interface ProgressRow {
  key: string;
  class: string;
  level: number;
  titles: number;
  /**
   * Titles in the file's title_catalog rows this key does not hold; null when the file has no catalog rows. Achievements,
   * reputations and quest chains have no owned rows any more, so nothing is missing from them here.
   */
  missingTitles: number | null;
  /**
   * The character a `/everloot link` row in this file ties to this key (its completionKey), with the path of its page on
   * the site; null when no link row names the key. Read on this computer only.
   */
  linkedAs: { name: string; realm: string; path: string } | null;
  /** The addon's lockout_owned rows for this key that have not reset yet; never in an upload, not given to Chat, sent only by private sync for a linked character. */
  lockouts: LockoutRow[];
  /** Present only for a complete, validated capture, including one with no lockouts. */
  lockoutsCapturedAt?: string;
}
export interface LockoutRow {
  instance: string;
  /** The game's difficulty name ("40 Player"), or "" when it gave none. */
  difficulty: string;
  killed: number;
  total: number;
  /** When the lockout resets, ISO 8601 UTC. */
  resetAt: string;
}
export interface CharactersInfo {
  characters: CharacterRow[];
  progress: ProgressRow[];
}


/**
 * The saved-builds sync into the EverlootBuilds slot addon. `off` without a key; `forbidden` when the key
 * lacks the "Read my saved builds" permission; `unavailable` while the site has saved builds switched off.
 */
export interface BuildsStatus {
  state: "off" | "running" | "ok" | "error" | "forbidden" | "unavailable";
  message: string;
  /** When the last sync that reached the site finished; null before one did. */
  syncedAt: string | null;
  /** How many builds the last sync wrote. */
  builds: number | null;
}

/**
 * One account file's last character link and private sync results, kept while the app runs from what the upload job's
 * link and sync steps returned. A run with nothing to answer leaves them as they were.
 */
export interface CharacterLinkStatus {
  file: string;
  /** "Name of Realm" the site linked from this file's codes, or synced as linked, since the app started. */
  linked: string[];
  /** Characters another account linked too, so neither link counts. */
  frozen: string[];
  /** When a link step last had codes to answer, or failed. */
  linkedAt: string | null;
  /** The last link step's refused codes or why codes wait; null when it went through. */
  linkError: string | null;
  /** When the site last kept a sync of this file's characters. */
  syncedAt: string | null;
  /** The characters and categories that sync kept. */
  synced: string[];
  categories: string[];
  /** The last sync step's refusal or problem; null when it went through. */
  syncError: string | null;
}

/** Signed in to everloot.app with one of the account's API keys; the page sees only its last four characters. */
export interface Account { signedIn: boolean; hint: string | null }

/** Everything the page knows. The main side sends a fresh one after every change. */
export interface AppState {
  version: string;
  platform: string;
  dataFolder: string;
  /** A problem reading settings.json at start, shown once on the page; null otherwise. */
  notice: string | null;
  settings: Settings;
  /** WoW: Forever's folder, when the chosen game folder is another client installed beside it; null otherwise. */
  foreverFolder: string | null;
  engine: EngineState;
  /** The desktop release check made once at start; null until it ran or when it could not reach GitHub. */
  update: UpdateCheck | null;
  updateProgress: UpdateProgress;
  /** Realms whose last full scan is older than a day (or never dated), for the tray reminder. */
  staleScans: ScanAge[];
  account: Account;
  builds: BuildsStatus;
  /** The last character link and sync results per account file; missing or empty before an upload had any. */
  links?: CharacterLinkStatus[];
  /** The site's last receipt for runs and boss pulls said it reads them; the settings page describes them only then. */
  runRecords?: boolean;
  /** A newer addon release the app did not install itself (the switch is off, or the install failed); shown in the tray. */
  addonUpdate?: string | null;
}

/** What `window.everloot` offers the page. Implemented in preload.ts over IPC. */
export interface EverlootApi {
  state(): Promise<AppState>;
  saveSettings(patch: Partial<Settings>): Promise<AppState>;
  detectGameFolders(): Promise<GameFolderCandidate[]>;
  pickGameFolder(): Promise<string | null>;
  pickTokenFile(): Promise<string | null>;
  runNow(job: Job): Promise<void>;
  setPaused(paused: boolean): Promise<void>;
  openDataFolder(): Promise<void>;
  /** The data folder's size, in total and per part. */
  dataUsage(): Promise<DataUsage>;
  /**
   * Empties the data folder once the window's dialog has asked, then starts the app over on its welcome screen.
   * Refused while a job, a chat answer, an update download or a builds sync is running. Resolves with the entries
   * that could not be deleted; the app then stays open until `relaunch`.
   */
  deleteLocalData(): Promise<string[]>;
  /** Starts the app over after `deleteLocalData` left something behind; does nothing otherwise. */
  relaunch(): Promise<void>;
  /** Opens the game's Interface/AddOns folder in the file manager. */
  openAddonsFolder(): Promise<void>;
  openConfig(): Promise<void>;
  openExternal(url: string): Promise<boolean>;
  checkForUpdates(): Promise<UpdateCheck>;
  /** Downloads the update to install on restart (Windows installs); progress arrives with the state. */
  updateDownload(): Promise<void>;
  /** Installs the downloaded update once the window's dialog has asked; false when it cannot (a newer release, a failed check or installer). */
  updateRestart(): Promise<boolean>;
  /** Offers the site's report form, a GitHub bug report with these diagnostics, or copies them. */
  reportBug(diagnostics: string): Promise<"opened" | "copied" | null>;
  /** Checks an everloot.app API key with the site and keeps it; throws with the reason when it is refused. */
  accountSignIn(key: string): Promise<AppState>;
  /** Signs in through the browser (everloot.app's connect page); throws with the reason when it does not finish. */
  accountConnect(): Promise<AppState>;
  /** Stops a browser sign-in that is still waiting. */
  accountConnectCancel(): Promise<void>;
  /** Forgets the key on this computer. */
  accountSignOut(): Promise<AppState>;
  uploadInfo(): Promise<FileSummary[]>;
  backups(): Promise<BackupInfo[]>;
  /** Asks the player to confirm, then copies the backup over the live file; returns the restored path or null when cancelled. */
  restoreBackup(file: string): Promise<string | null>;
  openBackupsFolder(): Promise<void>;
  marketInfo(): Promise<MarketInfo>;
  /** Looks an item up in the game's prices file: an item id or a link pasted from game chat. */
  marketLookup(text: string): Promise<PriceLookup>;
  askInfo(): Promise<AskInfo>;
  addonInfo(): Promise<AddonInfo>;
  /** Reads the saved builds from everloot.app with the account key and writes the EverlootBuilds slot addon. */
  buildsSync(): Promise<AppState>;
  installAddon(version: string): Promise<{ version: string; files: number }>;
  /** Setup only, before Start saves a folder: the addon version in the picked game folder, or null when it is not there. Read from disk; nothing is fetched. */
  setupAddon(folder: string): Promise<string | null>;
  /** Setup only: installs the newest addon release into the picked game folder, checked against SHA256SUMS like installAddon. */
  setupInstallAddon(folder: string): Promise<{ version: string; files: number }>;
  changes(): Promise<ChangeItem[]>;
  charactersInfo(): Promise<CharactersInfo>;
  exportCooldownReport(): Promise<boolean>;
  exportAuctionLedger(): Promise<boolean>;
  reportsInfo(query: import("./reports").ReportQuery): Promise<import("./reports").ReportInfo>;
  importCombatLog(playerGuid?: string, source?: "latest" | "file"): Promise<import("./combat-history").CombatImportReceipt | null>;
  runSimulation(profile: string, assumptions: { legacyPerks: "none"; pet: "none" }): Promise<import("../main/simulation").SimulationResult | null>;
  chatInfo(): Promise<ChatInfo>;
  chatSend(text: string, characterId?: string): Promise<ChatInfo>;
  chatClear(): Promise<ChatInfo>;
  /** Stops the answer being written; the pending chatSend resolves with what had arrived. */
  chatStop(): Promise<void>;
  /** Saves a provider pick (its key, if any, to a file in the data folder) and points config.json at it; the key never comes back to the page. */
  chatSetProvider(choice: ProviderChoice): Promise<ChatInfo>;
  /** Removes a saved provider and its key; without a kind, the one in use. */
  chatRemoveProvider(kind?: ProviderKind): Promise<ChatInfo>;
  /** Switches Chat and /ask to a model of a provider already saved. */
  chatUseModel(kind: ProviderKind, model: string): Promise<ChatInfo>;
  /** The models a provider serves now, read from the provider with the saved key; null when it cannot be read. */
  chatModels(kind: ProviderKind): Promise<ModelChoice[] | null>;
  onState(listener: (state: AppState) => void): () => void;
  /** The main side asks the page to open a screen: a tray entry or a notification was clicked. */
  onNavigate(listener: (page: string) => void): () => void;
  /** The Chat page's answer as it is written, until chatSend resolves. */
  onChatProgress(listener: (progress: ChatProgress) => void): () => void;
}
