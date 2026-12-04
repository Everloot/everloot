import { ONYXIA_ROUTES, onyxiaAttunementHref, onyxiaAttunementQuestion } from "./onyxia-attunement";
import { cookingTrainingQuestion, DIRGE } from "@kb/cooking-training";
import { ARTISAN_COOKING } from "@kb/cooking-training-file";

interface GuideLink { label: string; href: string; note: string }

const RAID_GUIDE = "/news/wow-forever-raids-dec-9-onyxia-attunement";

// Narrow aliases for published answers. Match the whole intent so a recipe, item, or raid loot lookup does not
// redirect to a guide that cannot answer it. Use governed public page links, never the data in a hidden catalog.
export function searchGuide(query: string): GuideLink | undefined {
  const q = query.replace(/[\u2019']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const training = cookingTrainingQuestion(query);
  if (training) {
    const { artisan, faction, href } = training;
    return {
      label: `${artisan ? "Artisan " : ""}Cooking training${faction ? ` · ${faction}` : ""}`,
      href,
      note: artisan && ARTISAN_COOKING ? `Raise the Cooking cap from ${ARTISAN_COOKING.cap} to ${ARTISAN_COOKING.nextCap}. Complete ${DIRGE.questName} with ${DIRGE.name} in Gadgetzan.`
        : faction ? `Where to train Cooking and which steps ${faction} players need.` : "Requirements, trainers and quest steps for Alliance and Horde.",
    };
  }

  const raid = q.match(/^(?:the )?(barrow deeps|hyjal summit)(?: (?:raid|entrances?|location|guide|release|release date|release time|reset))?$/)?.[1];
  if (raid) {
    const name = raid === "barrow deeps" ? "Barrow Deeps" : "Hyjal Summit";
    return { label: `${name} raid preparation`, href: RAID_GUIDE, note: "Release details, raid size and entrances from Blizzard's announcement." };
  }
  const attunement = onyxiaAttunementQuestion(query);
  if (attunement) {
    const { faction } = attunement;
    const start = faction && ONYXIA_ROUTES[faction].start;
    return { label: `Onyxia attunement${faction ? ` · ${faction}` : ""}`, href: onyxiaAttunementHref(faction),
      note: start ? `Start ${start.quest} with ${start.giver} at level ${start.minLevel}.` : "Drakefire Amulet requirements and both faction quest routes." };
  }
}
