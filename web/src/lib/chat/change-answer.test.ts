import { expect, test } from "vitest";
import { SERVED } from "@/lib/build-versions";
import type { ChangeEntry } from "@/lib/changes";
import { BLIZZARD_HOTFIXES, HOTFIX_REVIEW_DATE, HOTFIX_REVIEW_LABEL } from "@/lib/talents/hotfixes";
import { changeAnswer } from "./change-answer";
import { changeFollowUps, changesQuestion } from "./changes";

const TODAY = new Date("2026-12-04T12:00:00Z");

test("the build question distinguishes the file comparison, dated gameplay hotfixes and future unlocks", () => {
  const topic = changesQuestion("What changed in the last build?");
  expect(topic).toBe("build");
  const reply = changeAnswer(topic!, [], true, TODAY);
  expect(reply.text).toContain(`Live snapshot ${SERVED.build}`);
  expect(reply.text).toContain("Client files compared with");
  expect(reply.text).toContain("Blizzard hotfixes");
  // Notes reviewed after the day asked about are not shown yet; on or after the review day they are.
  expect(reply.sources).not.toContain(BLIZZARD_HOTFIXES);
  const reviewed = changeAnswer(topic!, [], true, new Date(`${HOTFIX_REVIEW_DATE}T12:00:00Z`));
  expect(reviewed.text).toContain(HOTFIX_REVIEW_LABEL);
  expect(reviewed.text).toContain("Arcane Wrath now correctly benefits from the Gnome racial Eureka! and the Arcane Subtlety talent");
  expect(reviewed.text).toContain("Rain of Fire");
  expect(reviewed.sources).toContain(BLIZZARD_HOTFIXES);
  const dayBefore = changeAnswer(topic!, [], true, new Date(Date.parse(`${HOTFIX_REVIEW_DATE}T12:00:00Z`) - 86_400_000));
  expect(dayBefore.sources).not.toContain(BLIZZARD_HOTFIXES);
  expect(reply.text).toContain("Dec 9, 2026");
  expect(reply.text).toContain("Blizzard feed could not refresh");
  expect(changeFollowUps(reply.steps).map((option) => option.label)).toEqual(["Latest hotfixes", "Blue posts", "What’s next?"]);
  expect(changesQuestion("Where does Linen Cloth drop?")).toBeNull();
});

test("blue posts come from the WoW: Forever timeline, and old unlocks are not presented as upcoming", () => {
  const post: ChangeEntry = { id: "forum:30552119", game: "forever", type: "post", source: "forum", at: "2026-12-01T15:00:00Z", title: "Forever update", url: "https://us.forums.blizzard.com/en/wow/t/update/30552119" };
  const reply = changeAnswer("blue", [
    { ...post, title: "Classic update", game: "classic" },
    { ...post, title: "Everloot editorial", source: "manual" },
    post,
  ], false, TODAY);
  expect(reply.text).toContain("Forever update");
  expect(reply.text).not.toContain("Classic update");
  expect(reply.text).not.toContain("Everloot editorial");
  expect(reply.sources).toEqual([post.url]);
  expect(changeAnswer("upcoming", [post], false, new Date("2026-12-10T12:00:00Z")).text).not.toContain("Barrow Deeps");
});
