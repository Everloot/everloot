import { type ContributionEvent, type EventKind, scoreSeason, seasonBounds } from "./open-source-score";

const GITHUB = "https://api.github.com";
const PAGE = "pageInfo { hasNextPage endCursor }";
const ACTOR = "login __typename ... on User { databaseId } ... on Bot { databaseId }";
const REVIEWS = `nodes { id submittedAt author { ${ACTOR} } } ${PAGE}`;
const CLOSES = `timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) {
  nodes { ... on ClosedEvent { createdAt actor { ${ACTOR} } } }
}`;

interface Actor { login: string; databaseId?: number; __typename: string }
interface RestUser { login: string; id: number; type: string }
interface Page<T> { nodes: (T | null)[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
interface Review { id: string; submittedAt: string | null; author: Actor | null }
interface Close { createdAt: string; actor: Actor | null }
interface Issue {
  number: number; updatedAt: string; closedAt: string | null;
  timelineItems: { nodes: (Close | null)[] };
}
interface Pull extends Issue {
  title: string; mergedAt: string | null; author: Actor | null; reviews: Page<Review> | null;
}
interface RestComment { id: number; created_at: string; user: RestUser | null }
interface RestCommit { sha: string; commit: { committer: { date: string } }; author: RestUser | null }

export interface ShippedChange { number: number; title: string; at: string }

function contributionActor(id: number | undefined, login: string, bot: boolean): ContributionEvent["actor"] | null {
  return Number.isSafeInteger(id) && id! > 0 && /^[a-z\d][a-z\d-]{0,38}(?:\[bot\])?$/i.test(login)
    ? { id: String(id), login, bot } : null;
}

function graphqlActor(actor: Actor | null) {
  return actor && contributionActor(actor.databaseId, actor.login, actor.__typename === "Bot");
}

function restActor(actor: RestUser | null) {
  return actor && contributionActor(actor.id, actor.login, actor.type === "Bot");
}

async function githubRequest(path: string, token?: string, body?: object) {
  const res = await fetch(`${GITHUB}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "Everloot open-source tracker",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
  return res;
}

export async function githubLogin(id: string): Promise<string> {
  if (!/^[1-9]\d{0,18}$/.test(id)) throw new Error("Invalid GitHub account");
  const res = await githubRequest(`/user/${id}`, process.env.GITHUB_TOKEN?.trim());
  const user = await res.json() as RestUser;
  if (String(user.id) !== id || user.type !== "User" || !restActor(user)) throw new Error("Unverified GitHub account");
  return user.login;
}

export async function collectOpenSourceSeason(repo: string, season: string, now: Date, token: string) {
  const [owner, name] = repo.split("/");
  const { start, end } = seasonBounds(season);
  const since = start.toISOString();
  const through = Math.min(end.getTime() - 1, now.getTime());
  const until = new Date(through).toISOString();
  const inSeason = (at: string) => Date.parse(at) >= start.getTime() && Date.parse(at) <= through;
  const events: ContributionEvent[] = [];
  const recent: ShippedChange[] = [];
  const add = (kind: EventKind, key: string, at: string | null, actor: ContributionEvent["actor"] | null) => {
    if (at && inSeason(at) && actor) events.push({ kind, key, at, actor });
  };

  async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const res = await githubRequest("/graphql", token, { query, variables });
    const data = await res.json() as { data?: T; errors?: unknown[] };
    if (data.errors?.length || !data.data) throw new Error("GitHub returned an incomplete activity query");
    return data.data;
  }

  async function walk<T>(read: (after: string | null) => Promise<Page<T>>, visit: (row: T) => boolean | Promise<boolean>) {
    let after: string | null = null;
    for (let pages = 0; pages < 200; pages++) {
      const page = await read(after);
      for (const row of page.nodes) if (row && !(await visit(row))) return;
      if (!page.pageInfo.hasNextPage) return;
      if (!page.pageInfo.endCursor || page.pageInfo.endCursor === after) break;
      after = page.pageInfo.endCursor;
    }
    throw new Error("GitHub activity pagination did not finish");
  }

  const queryRepository = <T extends Issue>(field: "issues" | "pullRequests", fields: string, visit: (row: T) => boolean | Promise<boolean>) =>
    walk(async (after) => {
      const { repository } = await gql<{ repository: Record<typeof field, Page<T>> & { isPrivate: boolean } }>(`query($owner: String!, $name: String!, $after: String) {
        repository(owner: $owner, name: $name) { isPrivate ${field}(first: 30, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
          nodes { number updatedAt closedAt ${fields} } ${PAGE}
        } }
      }`, { owner, name, after });
      if (!repository || repository.isPrivate) throw new Error("Tracked project is not public");
      return repository[field];
    }, visit);

  function close(row: Issue, kind: "issue-close" | "pr-close") {
    if (!row.closedAt) return;
    const event = row.timelineItems.nodes[0];
    if (event) add(kind, String(row.number), event.createdAt, graphqlActor(event.actor));
  }

  async function pull(pull: Pull) {
    if (pull.updatedAt < since) return false;
    if (pull.mergedAt) {
      add("merge", String(pull.number), pull.mergedAt, graphqlActor(pull.author));
      if (inSeason(pull.mergedAt)) recent.push({ number: pull.number, title: pull.title, at: pull.mergedAt });
    } else close(pull, "pr-close");
    if (pull.reviews) await walk(async (after) => {
      if (after === null) return pull.reviews!;
      const res = await gql<{ repository: { pullRequest: { reviews: Page<Review> } } }>(`query($owner: String!, $name: String!, $number: Int!, $after: String) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviews(first: 100, after: $after) { ${REVIEWS} } } }
      }`, { owner, name, number: pull.number, after });
      return res.repository.pullRequest.reviews;
    }, (review) => {
      add("review", review.id, review.submittedAt, graphqlActor(review.author));
      return true;
    });
    return true;
  }

  async function rest<T>(path: string, query: Record<string, string>, visit: (row: T) => void) {
    for (let page = 1; page <= 200; page++) {
      const params = new URLSearchParams({ ...query, per_page: "100", page: String(page) });
      const res = await githubRequest(`/repos/${repo}/${path}?${params}`, token);
      const rows = await res.json() as T[];
      if (!Array.isArray(rows)) throw new Error("Invalid GitHub activity page");
      rows.forEach(visit);
      if (!res.headers.get("link")?.includes('rel="next"')) return;
    }
    throw new Error("GitHub activity exceeded the refresh page limit");
  }

  await Promise.all([
    queryRepository<Pull>("pullRequests", `title mergedAt author { ${ACTOR} } ${CLOSES} reviews(first: 100) { ${REVIEWS} }`, pull),
    queryRepository<Issue>("issues", CLOSES, (issue) => {
      if (issue.updatedAt < since) return false;
      close(issue, "issue-close");
      return true;
    }),
    rest<RestComment>("issues/comments", { since }, (c) => add("comment", `issue:${c.id}`, c.created_at, restActor(c.user))),
    rest<RestComment>("pulls/comments", { since }, (c) => add("comment", `review:${c.id}`, c.created_at, restActor(c.user))),
    rest<RestCommit>("commits", { since, until }, (c) => add("commit", c.sha, c.commit.committer.date, restActor(c.author))),
  ]);
  const logins = Object.fromEntries(events.toSorted((a, b) => a.at.localeCompare(b.at)).filter((event) => !event.actor.bot).map(({ actor }) => [actor.id, actor.login]));
  return {
    scores: scoreSeason(season, now, events),
    recent: recent.sort((a, b) => b.at.localeCompare(a.at) || b.number - a.number).slice(0, 8),
    logins,
  };
}
