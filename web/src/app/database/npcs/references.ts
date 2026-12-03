interface ReferenceLink {
  title: string;
  href: string;
}

interface SourcedLink extends ReferenceLink {
  source: ReferenceLink;
}

interface PublishedLink extends ReferenceLink {
  publisher: string;
}

export interface NpcReferences {
  sources?: readonly ReferenceLink[];
  guides?: readonly PublishedLink[];
  outfit?: readonly { itemId: number; slot: string; source: ReferenceLink }[];
  sounds?: readonly (SourcedLink & { description: string })[];
  videos?: readonly PublishedLink[];
}

/**
 * Reviewed links by Forever NPC ID. A source must establish that the entry belongs to this NPC.
 * Outfit lists worn items with public item pages. Sounds link to audio approved for playback,
 * with a text equivalent. Videos link to the original publisher's page.
 */
const cooking = {
  guides: [{ title: "Cooking profession guide", href: "/tools/professions/cooking", publisher: "Everloot" }],
  videos: [{
    title: "Where to find the Expert Cookbook",
    href: "https://www.youtube.com/watch?v=JrHfXO5w2Yg",
    publisher: "MyPCisCrazy · YouTube",
  }],
} satisfies NpcReferences;

const references: Readonly<Partial<Record<number, NpcReferences>>> = {
  3955: {
    ...cooking,
    sources: [{ title: "Wowhead (WoW: Forever)", href: "https://www.wowhead.com/forever/npc=3955/shandrina" }],
  },
  12033: {
    ...cooking,
    sources: [
      { title: "Wulan screenshot (WoW-Professions)", href: "https://www.wow-professions.com/images/npc/forever/wulan-cooking-supplies-desolace.webp" },
      { title: "Wowhead (WoW: Forever)", href: "https://www.wowhead.com/forever/npc=12033/wulan" },
    ],
  },
};

export const npcReferences = (id: number): NpcReferences | undefined => references[id];
