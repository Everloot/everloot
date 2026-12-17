import { expect, test } from "vitest";
import { SITE } from "@everloot/protocol";
import { answerSources } from "../src/answer-sources.js";
import { openDb } from "../src/db.js";
import { replaceSourceRows } from "../src/entities.js";
import { evaluateQuestion } from "../src/question-eval.js";
import { TOPIC_ANSWER_IDS, topicAnswer } from "../src/topic-answers.js";

async function seed() {
  const db = openDb(":memory:");
  await replaceSourceRows(db, "warcraft-wiki-2023", ["lore_page"], [{
    kind: "lore_page", extId: "everloot", name: "Everloot", body: "An unrelated page that shares a word.",
    gameVersion: "lore", sourceUrl: "https://example.test/everloot", retrievedAt: "2023-11-13",
  }]);
  return db;
}

test.each([
  ["what is WoW Forever", "what-is-wow-forever", "en"],
  ["qué es WoW Forever", "what-is-wow-forever", "es"],
  ["when does Forever launch", "when-does-forever-launch", "en"],
  ["cuándo sale Forever", "when-does-forever-launch", "es"],
  ["what is Everloot", "what-is-everloot", "en"],
  ["¿Qué es Everloot?", "what-is-everloot", "es"],
  ["how does the Everloot addon work", "how-does-the-everloot-addon-work", "en"],
  ["cómo funciona el addon de Everloot", "how-does-the-everloot-addon-work", "es"],
  ["does Everloot read my character data", "does-everloot-read-my-character-data", "en"],
  ["Everloot lee los datos de mi personaje", "does-everloot-read-my-character-data", "es"],
  ["which faction has more players", "which-faction-has-more-players", "en"],
  ["qué facción tiene más jugadores", "which-faction-has-more-players", "es"],
] as const)("%s gets the curated %s answer in %s", (question, id, lang) => {
  expect(topicAnswer(question)).toMatchObject({ id, lang });
});

test.each([
  "what is WoW",
  "is Forever the same as Classic",
  "when does Hardcore start",
  "what is the best class for a new player",
  "how many players are on the realm",
  "what is Everloot's API",
  "does Everloot read my mind",
  // General data questions go to the normal search, not the character-data answer.
  "Does Everloot collect my information?",
  "Can Everloot upload my data?",
  "¿Everloot sube mis datos?",
])("%s has no curated topic answer", (question) => {
  expect(topicAnswer(question)).toBeNull();
});

test("every curated topic links an Everloot page and a source, in both languages", () => {
  for (const id of TOPIC_ANSWER_IDS) {
    const en = [...["what is WoW Forever", "when does Forever launch", "what is Everloot", "how does the Everloot addon work",
      "does Everloot read my character data", "which faction has more players"]].map(topicAnswer).find((a) => a?.id === id);
    expect(en, id).toBeTruthy();
    expect(en!.page.startsWith(`${SITE}/`)).toBe(true);
    expect(en!.source.url).toMatch(/^https:\/\//);
  }
  expect(topicAnswer("when does Forever launch")!.text).toContain("November 4, 2026, at 3:00 p.m. PST");
  expect(topicAnswer("cuándo sale Forever")!.text).toContain("4 de noviembre de 2026");
  // The preview is the website upload page's; the Desktop App path is stated separately, in both languages.
  for (const [question, preview, desktop, never] of [
    ["does Everloot read my character data", "on the website's upload page you preview everything", "optional Desktop App can upload after you log out", "the Desktop App never sends it"],
    ["Everloot lee los datos de mi personaje", "en la página de subida del sitio ves todo antes de enviarlo", "la Desktop App, que es opcional, puede subirlo cuando cierras sesión", "la Desktop App nunca los envía"],
  ] as const) {
    const text = topicAnswer(question)!.text;
    for (const part of [preview, desktop, never]) expect(text).toContain(part);
  }
  for (const question of ["how does the Everloot addon work", "cómo funciona el addon de Everloot"]) {
    expect(topicAnswer(question)!.text).toMatch(/upload page|página de subida/);
    expect(topicAnswer(question)!.text).toContain("Desktop App");
  }
  // A dated number says when it was true.
  expect(topicAnswer("which faction has more players")).toMatchObject({ asOf: "2026-12-10" });
});

test("a curated topic answer comes back alone, linked to its page, and the eval counts it as an answer", async () => {
  const db = await seed();
  const result = await answerSources(db, { question: "what is Everloot", limit: 8 }, null, null);
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toMatchObject({ kind: "curated", url: `${SITE}/about`, source: { url: `${SITE}/about` } });
  const subject = { kind: "topic" as const, name: "qué es Everloot", id: "everloot" };
  const asked = { id: "es:topic:topic:que-es-everloot", template: "topic", subject, text: "qué es Everloot", expects: { resolve: false, evidence: true }, lang: "es" as const };
  const row = await evaluateQuestion(db, asked as Parameters<typeof evaluateQuestion>[1], null, null);
  expect(row).toMatchObject({ realAnswer: true, page: true, evidenceKinds: ["curated"] });
});
