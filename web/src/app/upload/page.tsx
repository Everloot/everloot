import type { Metadata } from "next";
import Link from "@/components/Link";
import { pageMetadata } from "@/lib/seo";
import { latestAddonRelease } from "@/lib/addon-release";
import { REPO_URL } from "@/lib/source";
import { playerPagesOn } from "@/lib/player-pages";
import { armoryOn } from "@/lib/armory";
import { pullSummariesOn } from "@/lib/pull-summaries";
import { Card, Container, Disclosure, SectionHeading } from "@/components/ui";
import DocsIcon from "@/components/docs/DocsIcon";
import YourEverlootHeader from "@/components/YourEverloot";
import { trailFor } from "@/lib/breadcrumbs";
import UploadClient from "./UploadClient";
import TrackedDownload from "@/components/TrackedDownload";

export const metadata: Metadata = {
  ...pageMetadata({ title: "Upload WoW Forever Addon Data", description: "Download the Everloot addon for WoW: Forever and upload what it collected. You preview everything before it is sent, and no account is needed.", path: "/upload" }),
};

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const savePaths = [
  ["Windows", String.raw`World of Warcraft\_forever_\WTF\Account\<ACCOUNT>\SavedVariables\Everloot.lua`],
  ["macOS", "/Applications/World of Warcraft/_forever_/WTF/Account/<ACCOUNT>/SavedVariables/Everloot.lua"],
];

export default function UploadPage() {
  const addon = latestAddonRelease();
  return (
    <Container>
      <YourEverlootHeader
        current="/upload"
        title="Upload addon data"
        lede="Review and share observations recorded while you play WoW: Forever."
        trail={trailFor("/upload")!}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <UploadClient playerPages={playerPagesOn()} pullSummaries={pullSummariesOn()} />
        <aside aria-label="Upload help" className="min-w-0 space-y-4">
          <Card as="section" aria-labelledby="auto-upload" padding="sm" className="space-y-3">
            <span className="inline-flex size-10 items-center justify-center rounded-control border border-line bg-canvas text-accent">
              <DocsIcon name="monitor" className="size-5" />
            </span>
            <h2 id="auto-upload" className="text-h2 font-semibold text-fg">Upload automatically</h2>
            <p className="text-cell text-fg-2">Everloot Desktop can send anonymous observations after you log out or <code>/reload</code>.</p>
            <Link href="/addon#desktop" className="btn btn-sm">Get the Desktop App</Link>
          </Card>
          <Card padding="sm" className="space-y-2">
            <SectionHeading size="data">Upload help</SectionHeading>
            <Disclosure id="save-file" summary="Find your SavedVariables file" wide>
              <div className="space-y-3 pb-3">
                <p>Log out or reload first. Replace {"<ACCOUNT>"} with your account folder name.</p>
                <dl className="space-y-2">
                  {savePaths.map(([system, path]) => <div key={system}>
                    <dt className="font-medium text-fg">{system}</dt>
                    <dd className="mt-1 rounded-control bg-canvas px-2 py-1.5"><code className="[overflow-wrap:anywhere]">{path}</code></dd>
                  </div>)}
                </dl>
                <p>If you installed the game elsewhere, start from that World of Warcraft folder. Keep your original file.</p>
              </div>
            </Disclosure>
            <Disclosure id="recorder" summary="Already recording with Polestar?">
              <div className="space-y-3 pb-3">
                <p>You do not need Everloot&apos;s addon for this. Choose <code>Polestar_Recorder.lua</code> from the same SavedVariables folder. You do not need an account, and you do not need to install anything else.</p>
                <p>Character names, realms, session names and notes stay on your computer. What you send is a report, not a fact. Published facts need agreement from three different characters, uploading from three different addresses.</p>
                <p><a className={link} href="https://github.com/fitzforge/polestar" rel="noopener">Polestar Recorder</a></p>
              </div>
            </Disclosure>
            <Disclosure id="collect" summary="Install the Everloot addon">
              <div className="space-y-3 pb-3">
                {addon && <p><TrackedDownload className={link} href={addon.downloadPath} addon="everloot" to="site" download>Download addon {addon.version}</TrackedDownload></p>}
                <p>Extract Everloot into <code>_forever_/Interface/AddOns</code>, reload the game, and run <code>/everloot status</code>.</p>
                <p>Licence: AGPL-3.0. <a className={link} href={REPO_URL} rel="noopener">Source code</a>. <Link className={link} href="/addon">Install guide and checksums</Link>.</p>
              </div>
            </Disclosure>
          </Card>
          <section aria-labelledby="upload-data-policy" className="space-y-2 px-1 text-meta text-fg-2">
            <h2 id="upload-data-policy" className="font-semibold text-fg">Sharing and publication</h2>
            <p>Open-world sightings stay anonymous. Guild data requires verified officer authority.</p>
            <p>Uploaded observations are published under CC BY-SA 4.0, credited to Everloot contributors.</p>
            <p><a className={link} href={`${REPO_URL}/blob/main/docs/DATA_POLICY.md`} rel="noopener">Read the data policy</a></p>
            {armoryOn() && <p><Link href="/armory/submit" className={link}>Add a character profile</Link> or <Link href="/settings#characters" className={link}>manage character sync</Link>.</p>}
          </section>
        </aside>
      </div>
    </Container>
  );
}
