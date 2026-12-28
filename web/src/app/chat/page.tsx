import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import ChatClient from "@/components/chat/ChatClient";
import EdgeDegraded from "@/components/EdgeDegraded";
import { classAndProfessionIcons, loadSiteAssets, siteAssetsFailed } from "@/lib/game-assets";
import { chatWorkspaceOn } from "@/lib/chat/workspace";
import { profilesOn } from "@/lib/profiles";
import { savedBuildsOn } from "@/lib/saved-builds";
import { absoluteUrl, pageMetadata } from "@/lib/seo";
import { ARTISAN_COOKING } from "@kb/cooking-training-file";

const TITLE = "Ask Everloot";
const description = "Ask about WoW: Forever for free with sources from Everloot. Connecting your own AI is optional. Your key lasts only in this tab.";

export const metadata: Metadata = pageMetadata({ title: TITLE, description, path: "/chat" });

// The suggestion cards' icons come from the asset manifest, like the home page's, and load only from the asset bucket the page's policy allows.
const allowed = (url: string | undefined) => (url && /^https:\/\/assets\.everloot\.app\//.test(url) ? url : undefined);

// No ad slot here: the page is a conversation. It fills the screen under the header (ChatClient is fixed there),
// with no footer. The workspace switch is read at build time, so the page stays static;
// the browser fetches private projects and chats, and the free model's providers, which are the running site's setting and not the build's.
export default async function ChatPage() {
  const assets = await loadSiteAssets();
  const icons = classAndProfessionIcons(assets);
  const warrior = allowed(icons.classes.find((c) => c.key === "warrior")?.icon);
  return (
    <>
      <EdgeDegraded when={siteAssetsFailed(assets)} />
      <JsonLd data={{ "@context": "https://schema.org", "@type": "WebPage", name: "Ask Everloot", url: absoluteUrl("/chat") }} />
      <h1 className="sr-only">{TITLE}</h1>
      <ChatClient savedBuilds={savedBuildsOn()} profiles={profilesOn()} workspace={chatWorkspaceOn()} icons={{ warrior }}
        cooking={ARTISAN_COOKING ?? undefined} />
    </>
  );
}
