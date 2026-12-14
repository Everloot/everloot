import { ONYXIA_ATTUNEMENT_SOURCE, onyxiaAttunementHref } from "../../web/src/lib/onyxia-attunement.js";

type SourcedAnswer = {
  text: string;
  source: { title: string; url: string };
  asOf: string | null;
  page?: string;
};

type ForeverAnswer = { kind: "scope"; text: string } | ({ kind: "sourced" } & SourcedAnswer);

const RETAIL_SCOPE = "Everloot covers WoW: Forever. This question asks about Retail WoW.";
const WRIT_HOTFIX = "https://news.blizzard.com/en-us/article/24315281/wow-forever-hotfixes-december-8-2026";
const WRIT_REWARDS = [
  { rank: "Journeyman", text: "175 reputation and up to 1 gold" },
  { rank: "Expert", text: "225 reputation and up to 2 gold 50 silver at level 20+" },
  { rank: "Artisan", text: "300 reputation and up to 6 gold at level 35+" },
];
const AMULET = "(?:the )?(?:drakefire|dragonfire) amulet";
const EQUIP_QUESTION = new RegExp(
  `^(?:(?:(?:do (?:i|we|you) (?:have|need) to|(?:must|should) (?:i|we|you)) (?:equip|wear) ${AMULET})|` +
  `(?:(?:does ${AMULET} (?:need|have) to be|must ${AMULET} be) equipped))` +
  "(?: (?:to (?:enter|get into)|for) onyxias?(?: lair)?)?$",
);

/** Direct public replies checked before generic evidence retrieval or model use. */
export function foreverAnswer(question: string): ForeverAnswer | null {
  const q = question.toLowerCase().replace(/[\u2019']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const retail = /\b(?:wow retail|retail wow|(?:in|on|for) retail)\b|\bretail$/.test(q);
  if (retail && !/\b(?:forever|(?:not (?:in |on |for )?|at )retail|retail (?:vs|versus|price))\b/.test(q)) {
    return { kind: "scope", text: RETAIL_SCOPE };
  }
  if (/\b(?:retail|classic era|anniversary|hardcore|outland|tbc|wrath|dragonflight)\b/.test(q)) return null;
  const forever = q.replace(/\s+in (?:wow |world of warcraft )?forever$/, "");
  if (EQUIP_QUESTION.test(forever)) return {
    kind: "sourced",
    text: "Keep the Drakefire Amulet in your bags. You can leave it unequipped.",
    source: { title: "Blizzard’s Forever raid guide", url: ONYXIA_ATTUNEMENT_SOURCE },
    asOf: null,
    page: `https://everloot.app${onyxiaAttunementHref()}`,
  };

  const namedWrit = /\b(?:craftsmans|artisan|expert|journeyman) (?:craftsmans )?writs?\b/.test(forever);
  const frequency = /\b(?:daily|repeat(?:able)?|once|one time)\b/.test(forever);
  const reward = /\b(?:rep|reputation|rewards?|gold)\b/.test(forever);
  if (!namedWrit || (!frequency && !reward) || /\b(?:where|farm|buy|materials?|cost|recipe|unlock|completed|completion|my|before|previously|used to|than|compare)\b/.test(forever)) return null;
  const words = forever.split(" ");
  const selected = WRIT_REWARDS.filter(({ rank }) => words.includes(rank.toLowerCase()));
  const rewards = (selected.length ? selected : WRIT_REWARDS).map(({ rank, text }) => `${rank}: ${text}`).join(". ");
  return {
    kind: "sourced",
    text: `Craftsman’s Writs are one-time quests in WoW: Forever as of Blizzard’s December 8, 2026 hotfix.${reward ? ` ${rewards}.` : ""}`,
    source: { title: "Blizzard’s December 8 Forever hotfix", url: WRIT_HOTFIX },
    asOf: "2026-12-08",
  };
}
