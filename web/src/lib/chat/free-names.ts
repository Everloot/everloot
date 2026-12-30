/** Who answers Everloot (free) now, from /api/chat/free/names; rejects when the site cannot say. */
export async function fetchFreeNames(): Promise<string[]> {
  const res = await fetch("/api/chat/free/names", { cache: "no-store", signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { names } = (await res.json()) as { names?: unknown };
  if (!Array.isArray(names)) throw new Error("No names");
  return names.filter((name): name is string => typeof name === "string");
}
