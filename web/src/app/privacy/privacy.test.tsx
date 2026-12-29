import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import PrivacyPage from "./page";

const html = renderToStaticMarkup(<PrivacyPage />).replace(/&#x27;|&apos;/g, "'");
const text = html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
const policy = readFileSync(new URL("../../../../docs/DATA_POLICY.md", import.meta.url), "utf8").replace(/\s+/g, " ");

test("says what Battle.net sign-in stores", () => {
  expect(html).toContain("Battle.net Account ID");
  expect(html).toContain("BattleTag");
});

test("says provider tokens are not kept", () => {
  expect(html).toContain("We don't keep your Battle.net access token");
});

test("says sessions carry no IP address", () => {
  expect(html).toContain("stored with no IP address and no browser details");
});

test("says a session ends at most 30 days after the last visit", () => {
  expect(html).toContain("It ends at most 30 days after your last visit.");
  expect(html).not.toContain("up to 30 days");
});

test("no emoji or pictographs", () => {
  expect(html).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{25A0}-\u{25FF}]/u);
});

test("the cookie line mentions the short-lived sign-in state cookie", () => {
  expect(text).toContain("short-lived one, 10 minutes, that holds the sign-in state while you are at Battle.net");
});

test("the census paragraph says how it starts and leaves, what is kept, what is never read and when counts show", () => {
  for (const claim of [
    "on in a new install of the addon",
    "/everloot census on",
    "/everloot census off",
    "only if you allowed it in the Everloot Desktop App",
    "race, class, level and faction for your own characters, with the realm name",
    "players near you: ones you target, mouse over or group with, and ones the game shows a nameplate for",
    "your own nameplate settings decide which players get one",
    "never reads another player's name, guild, gear or position",
    "keyed one-way hash",
    "number of the server",
    "never published one by one",
    "at least 10 characters reported by at least 3 installs",
  ]) expect(text).toContain(claim);
});

test("nameplates are named for the census only: the player pages item never reads them", () => {
  const playerPages = html.slice(html.indexOf('id="player-pages"'));
  const item = playerPages.slice(0, playerPages.indexOf("</li>"));
  expect(item).toContain("target, mouse over or group with");
  expect(item).not.toMatch(/nameplate/i);
  expect(text).toContain("Last updated: Nov 18, 2026");
});

test("contribution identity requires explicit receipt opt-in and explains scope, audience and withdrawal", () => {
  for (const claim of [
    "Contribution identity (optional):",
    "you may explicitly choose one of your own linked characters with a public page",
    "authorized human operators",
    "self-reported request context",
    "previous uploads are not named automatically",
    "Anonymous uploads continue to work.",
    "Default agent summaries contain aggregate counts only and cannot retrieve named detail.",
    "remove all your contribution identity choices on the upload page",
    "Each detail read checks current visibility and suppression.",
    "whichever happens first",
  ]) expect(text).toContain(claim);
});

test("saved builds: what is kept, that characters are typed labels, that a shared link is public, and deletion", () => {
  for (const claim of [
    "its share codes, the game build, the name and notes you type, and the character you file it under",
    "A character is only a label you type",
    "We don't check it against the game, and nobody else sees it",
    "Anyone you give it to can see the build's name, notes and talents",
    "Turning the link off or deleting the build stops it at once",
    "Deleting your account deletes them all",
    "Saved builds and characters: until you delete them or your account.",
  ]) expect(text).toContain(claim);
  for (const claim of [
    "Character labels are typed, not checked.",
    "A shared link is public to anyone who has it.",
    "deletes every saved build and label with it",
  ]) expect(policy).toContain(claim);
});

test("profiles: private by default, what a public profile shows and never shows, and deletion", () => {
  for (const claim of [
    "a handle, a display name, a status",
    "Your profile is private: only you see it.",
    "only the parts you tick: your characters (name, class and realm), your shared builds and your status",
    "It never shows your BattleTag, your email or a build you did not share",
    "search engines index it only while it is public",
    "Deleting your account deletes your profile with it.",
    "unless you show your characters on a public profile",
    "Handle, display name, status and profile choices: until you change them or delete your account.",
  ]) expect(text).toContain(claim);
  for (const claim of [
    "## Profiles",
    "Private by default.",
    "It never shows the BattleTag, the email, a label's note or a build that is not shared.",
    "A handle changes at most 5 times a day.",
  ]) expect(policy).toContain(claim);
});

test("linked characters: private until a page is turned on, how a dispute is settled, the hide form, and never verified", () => {
  const items = html.slice(html.indexOf('<li id="linked-characters">'), html.indexOf('<li id="chat-projects">'));
  expect(items).toContain('href="/players/opt-out"');
  expect(items).toContain('href="mailto:hello@everloot.app"');
  expect(items.toLowerCase()).not.toContain("verified");
  for (const claim of [
    "Link rows never go in an upload.",
    "Neither the game's id nor the install id is stored.",
    "We don't check it with Blizzard.",
    "until we settle it: write to hello@everloot.app and we reply within 7 days",
    "A linked character is private: only you see it, unless you give it a public page.",
    "It never shows your BattleTag, your email, your account, your handle or the hashes.",
    "Search engines are asked not to index it.",
    "Anyone can hide a character on the hide form, without an account",
    "Linked characters are unlinked, and their public pages turned on or off, on your Settings page.",
    "Linked characters and their page settings: until you unlink the character or delete your account.",
  ]) expect(text).toContain(claim);
  for (const claim of [
    "## Public character pages",
    "it never calls the character verified or owned",
    "write to hello@everloot.app: we reply within 7 days",
  ]) expect(policy).toContain(claim);
});

test("private sync: what the app sends, that the link decides, private by default, deletion, and never verified", () => {
  const item = html.slice(html.indexOf('<li id="private-sync">'), html.indexOf('<li id="chat-projects">'));
  expect(item.toLowerCase()).not.toContain("verified");
  for (const claim of [
    "Sync my linked characters",
    "the active talent build",
    "Every category starts off.",
    "kept only when your account holds a live link to that character",
    "only the newest capture of each category",
    "Nothing synced is public until you turn your page on and that section on.",
    "Turning a category's sync off deletes what was synced for it at once; unlinking the character or deleting your account deletes all of it.",
    "Synced data is turned on and off, and each section shown or hidden, on your Settings page.",
    "Synced character data: the newest capture of each category, until you turn that category off, unlink the character or delete your account.",
  ]) expect(text).toContain(claim);
  for (const claim of [
    "## Private sync and owner-published sections",
    "In effect from 6 November 2026",
    "The link decides, not the computer.",
    "achievements this character earned",
  ]) expect(policy).toContain(claim);
  expect(policy).not.toContain("Not in effect yet.");
});

test("chat's free model: what goes to the provider, what never does, and what we keep", () => {
  for (const claim of [
    "Chat's free model (optional):",
    "go through our server to Groq, or to Cloudflare Workers AI when Groq is busy or at its limit",
    "Each answer names the provider that wrote it.",
    "A character or note goes only if you attach it.",
    "Nothing else of yours goes: no account details, no key, no cookie and not your address.",
    "The proxy forwards the questions and answers without storing them.",
    "Groq's terms say it does not train models on them",
    "Cloudflare says it does not use Workers AI content to train models",
    "Rate-limit hashes: a short time, long enough to enforce the limit (a day for Chat's free model), then discarded.",
  ]) expect(text).toContain(claim);
  for (const claim of [
    "## Chat",
    "Everloot (free)",
    "Groq first, then Cloudflare Workers AI",
    "No account data, no key, no cookie and no address goes to the provider.",
    "Cloudflare's say it does not use Workers AI content to train models",
  ]) expect(policy).toContain(claim);
});

test("the retention list says how long census rows are kept", () => {
  expect(text).toContain("Census rows: as long as the upload they came in, and removed with it.");
});

test("the player pages paragraph links the hide form", () => {
  expect(text).toContain("on the hide form");
  expect(html).toContain('href="/players/opt-out"');
});

test("the data policy says the same about the census", () => {
  for (const claim of [
    "on in a new install",
    "off until `/everloot census on`",
    "never their name, guild, gear or position",
    "HMAC-SHA256",
    "keeps the server id",
    "census rows are dropped and nothing from them is stored",
    "never published row by row",
    "at least 10 characters reported by at least 3 installs",
  ]) expect(policy).toContain(claim);
});

test("the boss pulls item shows once the site collects them, and says what the data policy says", () => {
  expect(html).not.toContain('id="boss-pulls"');
  vi.stubEnv("EVERLOOT_PULL_SUMMARIES", "1");
  try {
    const on = renderToStaticMarkup(<PrivacyPage />).replace(/&#x27;|&apos;/g, "'");
    let said = on;
    for (let prev = ""; prev !== said;) { prev = said; said = said.replace(/<[^>]*>/g, ""); }
    said = said.replace(/\s+/g, " ");
    expect(on).toContain('id="boss-pulls"');
    expect(on).toContain('href="/players/opt-out"');
    for (const claim of [
      "each member of your group by name and realm", "never reads their gear, guild, position or chat", "/everloot pulls off",
      "from the upload page, after a preview, or from the Everloot Desktop App", "privately for a year", "show them nowhere",
      "deleted from every stored pull and left out of later uploads",
    ]) expect(said).toContain(claim);
    for (const claim of [
      "each member of your group by name and realm", "never reads their gear, talents, guild, position or chat", "/everloot pulls off",
      "keeps each one for a year after it was received", "deleted from every stored pull at once", "the command-line uploader never sends them",
    ]) expect(policy).toContain(claim);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("the armory item shows once the armory is on, dates the page, and says what a hide does as the data policy does", () => {
  expect(html).not.toContain('id="armory"');
  vi.stubEnv("EVERLOOT_ARMORY", "1");
  try {
    const on = renderToStaticMarkup(<PrivacyPage />).replace(/&#x27;|&apos;/g, "'");
    const said = on.slice(on.indexOf('id="armory"')).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    expect(on).toContain('href="/armory/hide"');
    expect(said).toContain(
      "Anyone can hide a character, without an account, on the armory hide form. Once we confirm the hide, new visits to the armory leave the character out. We delete its stored data right away. If some of it is in use at that moment, we try again during our hourly cleanup. We leave it out of future updates from Blizzard. If an update was already running when you hid it, that update may still ask Blizzard about your character, but we don't save the answer.",
    );
    expect(on.replace(/<[^>]+>/g, "")).toContain("Last updated: Dec 29, 2026");
    expect(policy).toContain(
      "Once the hide is confirmed, new visits to the armory leave the character out. Its character row, roster memberships and queued character requests are deleted right away. If some of them are in use at that moment, deletion is tried again during the hourly cleanup.",
    );
  } finally {
    vi.unstubAllEnvs();
  }
});

test("the policy says the site shows no ads and names no ad network", () => {
  expect(text).toContain("Everloot shows no ads and loads no advertising script");
  expect(text).toContain("There are no advertising cookies.");
  expect(text).not.toMatch(/AdSense|Google Ads Settings/);
});
