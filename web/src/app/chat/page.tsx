import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import ChatClient from "@/components/chat/ChatClient";
import { freeChatNames } from "@/lib/chat/free-chat";
import { classAndProfessionIcons, loadSiteAssets } from "@/lib/game-assets";
import { chatWorkspaceOn } from "@/lib/chat/workspace";
import { profilesOn } from "@/lib/profiles";
import { savedBuildsOn } from "@/lib/saved-builds";
import { absoluteUrl, pageMetadata } from "@/lib/seo";
import { artisanCooking } from "@/lib/cooking-training";
import { professionRankStops, PROFESSION_TRAINER_SOURCE_URL } from "@/lib/profession-guide-data";

const TITLE = "Ask Everloot";
const description = "Ask about WoW: Forever for free with sources from Everloot. Connect your own AI provider in Chat if you prefer. No key is needed to get started.";

export const metadata: Metadata = pageMetadata({ title: TITLE, description, path: "/chat" });

// The suggestion cards' icons come from the asset manifest, like the home page's, and load only from the asset bucket the page's policy allows.
const allowed = (url: string | undefined) => (url && /^https:\/\/assets\.everloot\.app\//.test(url) ? url : undefined);

// No ad slot here: the page is a conversation. It fills the screen under the header (ChatClient is fixed there),
// with no footer. The workspace switch and the free model's providers
// (only their names, never a key) are read at build time, so the page stays static; private projects and chats are fetched by the browser.
export default async function ChatPage() {
  const icons = classAndProfessionIcons(await loadSiteAssets());
  const warrior = allowed(icons.classes.find((c) => c.key === "warrior")?.icon);
  const cooking = artisanCooking(professionRankStops(185));
  return (
    <>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "WebPage", name: "Ask Everloot", url: absoluteUrl("/chat") }} />
      <h1 className="sr-only">{TITLE}</h1>
      <ChatClient savedBuilds={savedBuildsOn()} profiles={profilesOn()} workspace={chatWorkspaceOn()} freeChat={freeChatNames()} icons={{ warrior }}
        cooking={cooking ? { ...cooking, source: PROFESSION_TRAINER_SOURCE_URL } : undefined} />
    </>
  );
}
