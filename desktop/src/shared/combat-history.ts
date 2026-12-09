import type { CombatLogReport } from "./combat-log";

export interface CombatHistorySync {
  status: "sent" | "paused" | "unavailable" | "retry" | "unlinked";
  stored: number;
  older?: boolean;
}

export interface CombatImportReceipt {
  report: CombatLogReport;
  sync?: CombatHistorySync;
}
