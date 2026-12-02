import { collectOpenSourceSeason } from "./open-source-github";
import { monthKey, previousSeason, type ContributionScore } from "./open-source-score";
import { authQuery } from "./supabase/server";

export const openSourceOn = () => process.env.EVERLOOT_OPEN_SOURCE === "1";

export interface PublicCredit {
  github_id: string;
  github_login: string;
  handle: string;
  display_name: string | null;
  character_name: string | null;
  character_realm: string | null;
}

type SnapshotPayload = Awaited<ReturnType<typeof collectOpenSourceSeason>>;
type StoredScore = Omit<ContributionScore, "githubId">;
type BoardCredit = Omit<PublicCredit, "github_id">;
export type BoardRow = StoredScore & { place: number; login: string; credit: BoardCredit | null };

export const validSeason = (value: string | undefined) => value && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) ? value : null;

export async function loadOpenSourceBoard(project: string, season: string, bots = false) {
  if (!openSourceOn()) return { state: "pending" as const };
  try {
    const [snapshot] = await authQuery<{
      computed_at: string; recent: SnapshotPayload["recent"]; entries: { score: StoredScore; credit: BoardCredit | null }[];
    }[]>("rpc/read_open_source_board", {
      method: "POST", body: JSON.stringify({ p_project_id: project, p_season: season, p_bots: bots }),
    });
    if (!snapshot) return { state: "pending" as const };
    const rows = snapshot.entries.map(({ score, credit }, index) => ({
      ...score, credit, login: score.botLogin ?? credit!.github_login, place: index + 1,
    }));
    return { state: "ready" as const, computedAt: snapshot.computed_at, recent: snapshot.recent, rows };
  } catch {
    return { state: "unavailable" as const };
  }
}

export async function availableSeasons(project: string, now: Date): Promise<string[]> {
  const current = monthKey(now);
  if (!openSourceOn()) return [current];
  try {
    const rows = await authQuery<{ season: string }[]>(`open_source_seasons?project_id=eq.${encodeURIComponent(project)}&select=season&order=season.desc`);
    return [...new Set([current, ...rows.map((s) => s.season)])];
  } catch {
    return [current];
  }
}

export async function refreshOpenSourceProject(project: { id: string; repo: string }, now: Date, token: string) {
  const active = monthKey(now);
  const previous = previousSeason(now);
  const metadata = await authQuery<{ season: string; computed_at: string }[]>(
    `open_source_seasons?project_id=eq.${encodeURIComponent(project.id)}&season=in.(${active},${previous})&select=season,computed_at`,
  );
  const refreshed: string[] = [];
  for (const season of [active, previous]) {
    const existing = metadata.find((row) => row.season === season);
    // Finalise the previous month once with data through UTC midnight.
    if (existing && (season === active
      ? now.getTime() - Date.parse(existing.computed_at) < 6 * 60 * 60 * 1000
      : monthKey(new Date(existing.computed_at)) > season)) continue;
    const { scores, recent, logins } = await collectOpenSourceSeason(project.repo, season, now, token);
    const saved = await authQuery<boolean>("rpc/save_open_source_season", {
      method: "POST", body: JSON.stringify({
        p_project_id: project.id, p_season: season, p_computed_at: now.toISOString(), p_scores: scores, p_recent: recent, p_logins: logins,
      }),
    });
    if (saved) refreshed.push(season);
  }
  return refreshed;
}

export interface LinkedGitHub { id: string; account_id: string }

export function linkedGitHub(userId: string) {
  return authQuery<LinkedGitHub[]>(`auth_account?select=id,account_id&provider_id=eq.github&user_id=eq.${encodeURIComponent(userId)}&order=created_at.asc,id.asc`);
}

export async function loadOpenSourceSettings(userId: string) {
  const id = encodeURIComponent(userId);
  const [accounts, rows, characters] = await Promise.all([
    linkedGitHub(userId),
    authQuery<{ auth_account_id: string; github_login: string; character_id: string | null }[]>(
      `open_source_credit?select=auth_account_id,github_login,character_id&user_id=eq.${id}&limit=1`,
    ),
    authQuery<{ id: string; name: string; realm: string }[]>(
      `character_links?select=id,name,realm,character_visibility!inner(page_public)&user_id=eq.${id}&status=eq.linked&character_visibility.page_public=eq.true&order=name.asc,realm.asc`,
    ),
  ]);
  return { accounts, choice: rows[0] ?? null, characters };
}

export async function publicOpenSourceCredit(handle: string): Promise<PublicCredit | null> {
  if (!openSourceOn()) return null;
  try {
    const rows = await authQuery<PublicCredit[]>(`open_source_public_credit?handle=eq.${encodeURIComponent(handle)}&limit=1`);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function activeContributionScore(project: string, githubId: string, now: Date): Promise<StoredScore | null> {
  try {
    const rows = await authQuery<{ score: StoredScore }[]>(
      `open_source_scores?project_id=eq.${encodeURIComponent(project)}&season=eq.${monthKey(now)}&github_id=eq.${encodeURIComponent(githubId)}&auth_account_id=not.is.null&select=score&limit=1`,
    );
    return rows[0]?.score ?? null;
  } catch {
    return null;
  }
}
