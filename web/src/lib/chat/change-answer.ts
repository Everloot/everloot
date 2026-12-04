import { ChangeEntry as BuildRecord, type ChangeEntry as BuildDiff } from "@kb/build-watch/changes";
import { DATES, POSTS } from "@/data/wow-forever-launch";
import { SERVED } from "@/lib/build-versions";
import { foldTitleDay, postDay, postPath, type ChangeEntry } from "@/lib/changes";
import { latestForeverBuild } from "@/lib/changes-facts";
import { absoluteUrl } from "@/lib/seo";
import { PUBLISHED_CHANGES } from "@/lib/talents/freshness-records";
import { BLIZZARD_HOTFIXES, CLASS_HOTFIX_NOTES, HOTFIX_REVIEW_DATE } from "@/lib/talents/hotfixes";
import { utcDay } from "@/lib/time";
import type { ChatReply } from "./agent";
import type { ChangeTopic } from "./changes";

const label = (text: string) => text.replace(/[\[\]`*\r\n]/g, "").trim();
const link = (text: string, href: string) => `[${label(text)}](${href})`;
const publishedCount = (rows: { spoiler: boolean }[]) => rows.filter((row) => !row.spoiler).length;
const officialPost = (entry: ChangeEntry) => entry.game === "forever" && (entry.source === "news" || entry.source === "forum" || entry.source === "bluesky");
const safeSource = (href: string | null | undefined): href is string => Boolean(href && /^https:\/\/[^\s<>()]+$/.test(href));

function snapshotDiff(): BuildDiff | null {
  const candidate = PUBLISHED_CHANGES.find((raw) => {
    const record = raw as { build?: { version?: string }; product?: string } | null;
    return record?.product === SERVED.product && record?.build?.version === SERVED.build;
  });
  const parsed = BuildRecord.safeParse(candidate);
  return parsed.success && parsed.data.live && !parsed.data.spoiler ? parsed.data : null;
}

function diffLines(diff: BuildDiff): string[] {
  const lines: string[] = [];
  if (diff.items && !diff.items.spoiler && diff.items.comparedTo === diff.previous?.buildId) {
    const { added, changed, removed } = diff.items;
    const counts = [added.length && `${added.length} added`, changed.length && `${changed.length} updated`, removed.length && `${removed.length} removed`].filter(Boolean);
    if (counts.length) lines.push(`- Item records: ${counts.join(", ")}.`);
  }
  const talents = diff.talents ? Object.values(diff.talents).reduce((sum, rows) => sum + publishedCount(rows), 0) : 0;
  if (talents) lines.push(`- Talent data: ${talents} recorded changes.`);
  if (diff.raidBuffs && diff.raidBuffs.comparedTo === diff.previous?.version) {
    const buffs = publishedCount(diff.raidBuffs.scopeChanges) + publishedCount(diff.raidBuffs.spellChanges);
    if (buffs) lines.push(`- Raid-buff data: ${buffs} recorded changes.`);
  }
  const maps = diff.mapChanges?.filter((row) => !row.spoiler) ?? [];
  for (const row of maps.slice(0, 3)) lines.push(`- Map data: ${label(row.name)} · ${label(row.change)}.`);
  return lines;
}

/** Uses the same published build records, forum entries and raid date as the Changes and WoW: Forever pages. */
export function changeAnswer(topic: ChangeTopic, timeline: ChangeEntry[], degraded: boolean, now = new Date()): ChatReply {
  const day = now.toISOString().slice(0, 10);
  const past = timeline.filter((entry) => entry.at <= now.toISOString());
  const posts = past.filter(officialPost);
  const lines: string[] = [];
  const sources = new Set<string>();
  const addSource = (url: string | null | undefined) => { if (safeSource(url)) sources.add(url); };
  const page = topic === "build" ? "/changes?show=builds" : topic === "hotfixes" ? "/changes?show=hotfixes" : topic === "blue" ? "/changes?show=posts" : "/wow-forever";

  function listPosts(entries: ChangeEntry[], limit: number): number {
    const rows = foldTitleDay(entries).slice(0, limit);
    for (const { entry } of rows) {
      const path = postPath(entry);
      lines.push(`- ${utcDay(postDay(entry))} · ${path ? link(entry.title, path) : label(entry.title)}`);
      addSource(entry.url);
    }
    return rows.length;
  }

  if (topic === "build") {
    const latest = latestForeverBuild(past);
    const diff = snapshotDiff();
    lines.push(`**WoW: Forever · ${SERVED.label} snapshot${SERVED.build ? ` ${SERVED.build}` : ""}**`);
    const detected = past.find((entry) => entry.game === "forever" && entry.type === "build" && entry.version === SERVED.build);
    if (detected) lines.push(`First seen by Everloot on ${utcDay(detected.at)}.`);
    if (latest?.version && latest.version !== SERVED.build) {
      lines.push(`The build watch also records **${latest.version}** as its latest detection. The comparison below uses the snapshot Everloot serves.`);
    }
    if (diff?.previous && !diff.initial) {
      lines.push("", `**Client files compared with ${diff.previous.version}**`, "");
      const facts = diffLines(diff);
      lines.push(...(facts.length ? facts : ["No differences are published for the tracked sections in this comparison."]));
      lines.push("", "These are file-derived changes. Blizzard’s gameplay notes are listed separately.");
      if (diff.readSet?.layoutChanged) lines.push("Table layout changes can affect this comparison.");
    } else {
      lines.push("", "A public comparison is unavailable for this snapshot.");
    }
    if (safeSource(detected?.diffUrl)) lines.push(link("Open the build diff", detected.diffUrl));
  }

  if (topic === "build" || topic === "hotfixes") {
    const hotfixes = posts.filter((entry) => entry.type === "hotfix");
    lines.push("", "**Blizzard hotfixes**", "");
    if (HOTFIX_REVIEW_DATE <= day && (!hotfixes[0] || postDay(hotfixes[0]) <= HOTFIX_REVIEW_DATE)) {
      lines.push(`${link("Reviewed hotfix notes", BLIZZARD_HOTFIXES)} · ${utcDay(HOTFIX_REVIEW_DATE)}`, "");
      addSource(BLIZZARD_HOTFIXES);
      for (const [name, notes] of Object.entries(CLASS_HOTFIX_NOTES)) {
        const latest = notes.find((note) => note.date === HOTFIX_REVIEW_DATE);
        if (latest) lines.push(`- **${name[0]!.toUpperCase()}${name.slice(1)}:** ${latest.text}`);
      }
    } else if (!listPosts(hotfixes, topic === "hotfixes" ? 5 : 2)) {
      lines.push("No dated WoW: Forever hotfix posts are available in Everloot’s timeline.");
    }
  }

  if (topic === "blue") {
    lines.push("**Blizzard posts about WoW: Forever**", "");
    if (!listPosts(posts.filter((entry) => entry.type === "post"), 5)) lines.push("No Blizzard announcements are available in Everloot’s timeline.");
  }

  if (topic === "upcoming" || (topic === "build" && day <= DATES.raids)) {
    lines.push("", "**Announced schedule**", "");
    if (day <= DATES.raids) {
      lines.push(`- **${utcDay(DATES.raids)}:** Blizzard scheduled Barrow Deeps, Hyjal Summit and Onyxia’s Lair to unlock. ${link("Blizzard’s raid overview", postPath(POSTS.raids) ?? "/wow-forever")}`);
      const raid = posts.flatMap((entry) => [entry, ...(entry.copies ?? [])]).find((entry) => entry.id === POSTS.raids.id);
      addSource(raid?.url);
    } else {
      lines.push("Everloot’s dated schedule has no later unlock recorded. Check Blizzard’s posts for new announcements.");
    }
  }

  if (degraded) lines.push("", "The Blizzard feed could not refresh. These references are from Everloot’s archive.");
  lines.push("", link(topic === "upcoming" ? "Open the Forever overview" : "Open the change timeline", page));
  const text = lines.join("\n").trim();
  return { text, model: null, sources: [...sources], pages: [absoluteUrl(page)], steps: [{ tool: "change_timeline", input: topic, chars: text.length }] };
}
