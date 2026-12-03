export const EVENT_WEIGHTS = { merge: 50, review: 15, "issue-close": 10, "pr-close": 5, comment: 2, commit: 1 } as const;
export type EventKind = keyof typeof EVENT_WEIGHTS;

export interface ContributionEvent {
  key: string;
  kind: EventKind;
  at: string;
  actor: { id: string; login: string; bot: boolean };
}

export interface ContributionScore {
  githubId: string;
  botLogin: string | null;
  xp: number;
  level: number;
  streak: number;
  bestStreak: number;
  merges: number;
  reviews: number;
  breakdown: Record<EventKind, number>;
  badges: string[];
}

const WEEK = 7 * 86_400_000;
const monday = (time: number) => WEEK * Math.floor((time + 3 * 86_400_000) / WEEK);

export const monthKey = (date: Date) => date.toISOString().slice(0, 7);

export function seasonBounds(season: string) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(season)) throw new Error("Invalid season");
  const start = new Date(`${season}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { start, end };
}

export const previousSeason = (date: Date) => monthKey(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1)));

export function scoreSeason(season: string, now: Date, events: readonly ContributionEvent[]): ContributionScore[] {
  const { start, end } = seasonBounds(season);
  const last = Math.min(end.getTime() - 1, now.getTime());
  const seen = new Set<string>();
  const totals = new Map<string, { botLogin: string | null; counts: Record<EventKind, number>; weeks: Set<number> }>();
  for (const event of events) {
    const time = Date.parse(event.at);
    const key = `${event.kind}:${event.key}`;
    if (!Number.isFinite(time) || time < start.getTime() || time > last || seen.has(key)) continue;
    seen.add(key);
    const { id, login, bot } = event.actor;
    const actor = totals.get(id) ?? {
      botLogin: bot ? login : null,
      counts: { merge: 0, review: 0, "issue-close": 0, "pr-close": 0, comment: 0, commit: 0 },
      weeks: new Set<number>(),
    };
    actor.counts[event.kind]++;
    if (event.kind === "merge") actor.weeks.add(monday(time));
    totals.set(id, actor);
  }
  return [...totals].map(([githubId, { botLogin, counts, weeks }]) => {
    let run = 0;
    let bestStreak = 0;
    let previous = -Infinity;
    for (const week of [...weeks].sort((a, b) => a - b)) {
      run = week === previous + WEEK ? run + 1 : 1;
      bestStreak = Math.max(run, bestStreak);
      previous = week;
    }
    const streak = previous >= monday(last) - WEEK ? run : 0;
    const breakdown = { ...counts };
    for (const kind of ["merge", "review", "issue-close", "pr-close"] as const) breakdown[kind] *= EVENT_WEIGHTS[kind];
    breakdown.comment = Math.min(counts.comment, 200) * EVENT_WEIGHTS.comment + Math.max(0, counts.comment - 200);
    breakdown.commit = Math.min(counts.commit, 500);
    const base = Object.values(breakdown).reduce((a, b) => a + b, 0);
    const xp = Math.round(base * (1 + (botLogin ? 0 : Math.min(streak, 10) / 10)));
    const level = 1 + [100, 500, 2_000, 5_000, 10_000].filter((threshold) => xp >= threshold).length;
    const badges = [
      counts.merge >= 1 && "First Merge",
      counts.merge >= 10 && "Ten Merges",
      counts.merge >= 50 && "Fifty Merges",
      counts.review >= 10 && "Second Pair of Eyes",
      counts["issue-close"] >= 10 && "Issue Closer",
      bestStreak >= 4 && "On a Roll",
    ].filter((badge): badge is string => Boolean(badge));
    return { githubId, botLogin, xp, level, streak, bestStreak, merges: counts.merge, reviews: counts.review, breakdown, badges };
  }).sort((a, b) => b.xp - a.xp || b.merges - a.merges || a.githubId.localeCompare(b.githubId));
}
