import type { Metadata } from "next";
import Link from "@/components/Link";
import { pageMetadata } from "@/lib/seo";
import { REVOKED_KEPT_DAYS, USAGE_KEPT_DAYS } from "@/lib/api-keys";
import { OPERATOR } from "@/lib/jsonld";
import { trailFor } from "@/lib/breadcrumbs";
import { ARMORY_KEPT_DAYS, armoryOn } from "@/lib/armory";
import { combatHistoryOn } from "@/lib/character-combat-history-store";
import { pullSummariesOn } from "@/lib/pull-summaries";
import { Container, PageHeader, Prose, SectionHeading, ReadingLayout, type TocItem } from "@/components/ui";
import { utcDay } from "@/lib/time";

export const metadata: Metadata = {
  ...pageMetadata({ title: "Privacy Policy", description: "How Everloot handles your data, cookies and usage statistics, and what happens to the addon files you upload to the WoW: Forever database.", path: "/privacy" }),
};

const SECTIONS: TocItem[] = [
  { id: "overview", label: "Overview" },
  { id: "controller", label: "Who is responsible" },
  { id: "collect", label: "Information we collect" },
  { id: "analytics", label: "Analytics" },
  { id: "advertising", label: "Advertising" },
  { id: "choices", label: "Your privacy choices" },
  { id: "rights", label: "Your rights" },
  { id: "retention", label: "How long we keep things" },
  { id: "children", label: "Children" },
  { id: "contact", label: "Contact" },
];

function Section({ id, children }: { id: string; children: React.ReactNode }) {
  const label = SECTIONS.find((s) => s.id === id)!.label;
  return (
    <section aria-labelledby={id}>
      <SectionHeading id={id}>{label}</SectionHeading>
      {children}
    </section>
  );
}

export default function PrivacyPage() {
  // The boss pulls item shows only once the site collects them (EVERLOOT_PULL_SUMMARIES), and dates the page with it.
  const pulls = pullSummariesOn();
  // The armory item shows only once the armory pages are on (EVERLOOT_ARMORY).
  const armory = armoryOn();
  const combatHistory = combatHistoryOn();
  // Linked characters, public character pages, the guild item's character page and private sync: 6 November.
  // The census paragraph gained nameplates on 9 November, which dates the page.
  // Private sync narrowed to raids and titles, and Blizzard's data on character pages: 17 November.
  // What a hide on the armory does, and when: 29 December.
  const updated = armory ? "2026-12-29" : combatHistory ? "2026-12-08" : "2026-11-18";
  return (
    <article>
      <Container width="reading">
        <PageHeader trail={trailFor("/privacy")!} title="Privacy Policy" meta={<span>Last updated: {utcDay(updated)}</span>} />
      </Container>
      <ReadingLayout items={SECTIONS}>
        <Prose>
          <Section id="overview">
            <p>
              Everloot (&ldquo;we&rdquo;, &ldquo;us&rdquo;) provides free utility
              tools for World of Warcraft players. We value your privacy and try to
              collect the minimum information possible.
            </p>
          </Section>

          <Section id="controller">
            <p>
              Everloot is an independent fan project run by {OPERATOR}, which decides
              what the site collects and is responsible for it under privacy law (the
              &ldquo;controller&rdquo;, where that term applies). You
              reach us at{" "}
              <a href="mailto:hello@everloot.app">hello@everloot.app</a>.
              The <Link href="/terms">Terms of Use</Link> cover the
              service itself; this page covers your data.
            </p>
          </Section>

          <Section id="collect">
            <p>
              Most of our tools run entirely in your browser. Data you enter into a
              calculator stays in your browser. A calculator share link encodes those
              values in the URL; anyone you give that link to can read them.
            </p>
            <ul>
              <li>
                <strong>Analytics:</strong> the tools listed under &ldquo;Analytics&rdquo;
                below. Each one is switched on only when we configure it, and the
                ones that use cookies or browser storage wait for your consent.
              </li>
              <li>
                <strong>Our own counters:</strong> our servers keep a daily count of
                calls to our API and to the public MCP endpoint, by endpoint or tool
                name, and, for the lookup tools on either, whether the lookup found
                something or nothing. These counts contain no IP address, install id,
                question or search text, looked-up name, account or other detail about
                who made the call. Rate limiting separately keeps
                a one-way hash of an address for a short time to enforce limits.
              </li>
              <li>
                <strong>Email (optional):</strong> if you sign up to be notified when
                an upcoming tool launches, we store your email to send you that single
                notification.
              </li>
              <li>
                <strong>Battle.net sign-in:</strong> we store your Battle.net Account ID
                and BattleTag to manage your account and sharing choices. The current
                sign-in flow requests identity and World of Warcraft profile permissions,
                but reads only your identity and BattleTag. We don&apos;t keep your
                Battle.net access token, or any other token Battle.net sends, after you
                sign in. Your session is a random token in an essential cookie. It ends
                at most 30 days after your last visit. It is stored with no IP address
                and no browser details, and signing out ends it. Signing in does not
                publish your named addon records or establish guild officer authority.
              </li>
              <li>
                  <strong>Other sign-in providers (optional):</strong> if you use Google,
                  Microsoft, Twitch or Discord, we store that provider&apos;s account ID,
                  your name, avatar URL, email address and whether the provider verified
                  the email. We do not keep provider access, refresh or identity tokens.
                  Matching emails link accounts automatically only when both are verified.
                  You can also link another login from your signed-in account settings.
                  Signing in with Discord does not add a bot or grant server permissions.
                  Sessions work as described above.
                </li>
                <li>
                  <strong>Email account (optional):</strong> if you make an account with
                your email instead of Battle.net, we store the email, the name you
                choose and a one-way hash of your password, never the password itself.
                We use the email only for account mail: the link that confirms it and
                password-reset links. That mail is sent through Resend, which handles
                the address only to deliver it. Sessions work as described for
                Battle.net above.
              </li>
              <li>
                <strong>API keys (optional):</strong> if you make a free API key on your
                Settings page, we store a one-way hash of it, the last four characters,
                its name, what you say it is for, its permissions, which account it
                belongs to, when it was made, when it expires, when it was last used and
                revoked, and a daily count of its requests per endpoint. Not what was
                asked. Revoking a key stops it at once, and so does its end date. Daily
                counts are kept {USAGE_KEPT_DAYS} days. A revoked key and its counts are deleted{" "}
                {REVOKED_KEPT_DAYS} days after it was revoked, or at once when you delete it on your
                Settings page. To delete
                your account and everything tied to it, email us (below).
              </li>
              <li id="saved-builds">
                <strong>Saved builds (optional):</strong> if you save a build in the talent
                calculator while signed in, we store its share codes, the game build, the name
                and notes you type, and the character you file it under. A character is only a
                label you type: a name, a class, and a realm and note if you add them. We don&apos;t
                check it against the game, and nobody else sees it, unless you show your characters
                on a public profile. Each build has a short link,
                on unless you turn it off. Anyone you give it to can see the build&apos;s name,
                notes and talents, but not your character or your name, unless you choose to show
                your name. Turning the link off or deleting the build stops it at once. You can
                delete builds and characters on My builds. Deleting your account deletes them all.
              </li>
              <li id="profiles">
                <strong>Profile (optional):</strong> on Settings you can choose a handle, a display
                name, a status (an emoji and a short line, cleared when you say), a main character
                and the character you are playing now. We store what you choose and nothing else.
                Your profile is private: only you see it. If you turn on your public profile, anyone
                can open it at its address and sees your handle, your display name, and only the
                parts you tick: your characters (name, class and realm), your shared builds and your
                status. It never shows your BattleTag, your email or a build you did not share, and
                search engines index it only while it is public. Turning it off hides it at once.
                Deleting your account deletes your profile with it.
              </li>
              <li id="linked-characters">
                <strong>Linked characters (optional):</strong> on Settings you can link a character
                you play to your account. The site gives you a short code; you type it on the character with{" "}
                <code>/everloot link &lt;code&gt;</code>, and the Everloot Desktop App, signed in to your account,
                sends the row it writes. Link rows never go in an upload. We store the character&apos;s name,
                realm, race, class, faction and level, when it was linked and last sent, and two keyed one-way
                hashes: one of the game&apos;s id for the character, and one of your install id with the
                addon&apos;s key for the character. Neither the game&apos;s id nor the install id is stored. We
                store a code only as a hash; it works once, for 15 minutes. If our census rows for that character
                disagree on its race, class or faction, the link is refused. A link shows that someone with this
                account also had an addon file in which the character typed the code. We don&apos;t check it with
                Blizzard. If a second account links the same character, it is frozen on both and shown nowhere
                until we settle it: write to{" "}
                <a href="mailto:hello@everloot.app">hello@everloot.app</a> and we reply within 7 days. A linked
                character is private: only you see it, unless you give it a public page.
              </li>
              <li>
                <strong>Public character page (optional):</strong> for each linked character you can turn on your
                part of its page at <code>/characters/&lt;ruleset&gt;/&lt;realm&gt;/&lt;name&gt;</code>. Anyone can
                open it and sees the character&apos;s name, level, race, class, faction and realm as you sent them,
                the day they were last sent, and a share image drawn from the same fields. Your part sits above,
                and apart from, what the player pages already show of the character. It never shows your BattleTag,
                your email, your account, your handle or the hashes. It says the details are self-reported and not
                checked against Blizzard. Search engines are asked not to index it. Turning the page off,
                unlinking the character or deleting your account removes your part and its images at once. A copy
                a link-preview service (Discord, X and others) has already fetched stays with that service. Anyone
                can hide a character on the <Link href="/players/opt-out">hide form</Link>, without an account; a
                hidden character cannot be linked and has no public page.
              </li>
              <li>
                <strong>Contribution identity (optional):</strong> after a browser upload, you may explicitly
                choose one of your own linked characters with a public page as the context for those upload
                receipts. This allows authorized human operators to see its name, realm, class, level and
                public page alongside that request in the private operations dashboard. The server checks
                your account, the character link and a matching key in the file. This is an account-linked,
                self-reported request context, not Blizzard verification or a claim that the character
                authored every record. Other characters observed in the file do not become submitters,
                and previous uploads are not named automatically. Anonymous uploads continue to work.
                Default agent summaries contain aggregate counts only and cannot retrieve named detail.
                Make the character private, hide or unlink it, delete your account, or remove all your
                contribution identity choices on the <Link href="/upload">upload page</Link> to withdraw
                its named association. Each detail read checks current visibility and suppression.
                We keep the private receipt association until you remove it, unlink the character,
                delete your account or the associated upload is deleted, whichever happens first.
              </li>
              <li id="private-sync">
                <strong>Private sync (optional):</strong> with an API key made with <em>Sync my linked
                characters</em>, the Everloot Desktop App sends your linked characters&apos; own progress from your
                addon file: this week&apos;s raid lockouts and the titles the character holds. You choose, per
                character, which of these are kept. Since 17 November 2026 the site no longer keeps the gear, the
                character sheet&apos;s stats, the active talent build, PvP, earned achievements, reputations or
                professions an older Desktop App still sends: it drops them, and what was synced for them is deleted,
                because Blizzard&apos;s character API supplies them. Every category starts off. A synced row is kept only when your account holds a live link to
                that character and that category is on, whichever computer sent it; anything else is dropped. We keep
                only the newest capture of each category, with a keyed one-way hash of the install that sent it so it
                can be found and deleted, never the install id itself. You see it on a signed-in preview of the
                character. Nothing synced is public until you turn your page on and that section on. The page says
                it is self-reported and not checked against Blizzard. Turning a category&apos;s sync off deletes what
                was synced for it at once; unlinking the character or deleting your account deletes all of it.
              </li>
              {combatHistory && <li id="combat-history">
                <strong>Private combat and PvP history:</strong> Desktop sends your linked character&apos;s own summary
                when you open a combat log, and records their outdoor killing blows from the addon save. It includes the
                time, observed encounter details and your numeric ability totals. The character link controls access.
                Raw logs, other players&apos; names, character GUIDs and precise positions stay on your computer.
                You can pause sync or delete the history on the signed-in character page. Deleting your account or unlinking
                the character removes the saved history. You can give a plugin access with the <em>Read my linked characters</em> key scope.
              </li>}
              {armory && <li id="character-blizzard">
                <strong>Blizzard&apos;s data on your character&apos;s page (optional):</strong> when a linked character
                is connected to its armory profile, its public page can show what Blizzard&apos;s character API
                returns for it: gear, stats, talents, professions, PvP, completed achievements, reputations and
                completed quests. Each part shows only while the page is public and you show that part on your account
                page, and it carries the time of Blizzard&apos;s read and the credit &quot;Data from Blizzard
                Entertainment&quot;. It is read from the armory each time and never copied into your account, so it
                goes when the armory deletes it. The synced gear rankings and their daily history were retired on 17
                November 2026 and deleted; the armory rankings replace them.
              </li>}
              <li id="chat-projects">
                <strong>Chat workspace:</strong> when the workspace is available, new chats you start
                while signed in are saved to your account. Your conversations, projects, notes and saved
                entries follow you to other devices. Only you can see them. A saved build or page is kept as a link
                to it and the label you type, not a copy of the build or the page. Notes are sent to
                your model only when you attach one to a question. Guest chats and existing browser
                chats stay in that browser. To copy eligible browser chats to your account, choose Import.
                Chat keys, unsent drafts and audio are never stored in your
                account. In Chat&apos;s All chats view you can download all of it or delete all of
                it; deleting your account deletes it too.
              </li>
              <li id="free-chat">
                <strong>Chat&apos;s free model (optional):</strong> when Chat offers Everloot (free) and you ask with
                it, your question, the earlier turns of that chat and what Everloot&apos;s lookups found go through
                our server to Groq, or to Cloudflare Workers AI when Groq is busy or at its limit, which writes the
                answer. Each answer names the provider that wrote it. A character or note goes only if you attach it.
                Nothing else of yours goes: no account details, no key, no cookie and not your address. The proxy
                forwards the questions and answers without storing them. To enforce the daily limit our server keeps a keyed one-way hash of
                your address for a day. Groq&apos;s terms say it does not train models on them and keeps them at most 30
                days, for reliability and abuse checks. Cloudflare says it does not use Workers AI content to train
                models and does not keep it once the request is answered. Everloot search, and a model you set up with
                your own key, do not use this.
              </li>
              <li>
                <strong>Uploads:</strong> files you send on the upload page
                (addon records plus a random install id — no account, no character
                login). Your anonymous observations are published as individual
                records without the install id, each with a per-install pseudonym (a keyed
                hash that cannot be turned back into the id), so anyone can check our counts. The
                facts the site states, such as drop rates, spawn points and recipe
                ranges, appear only after at least three installs report them.
                Install IDs are not proof of independent people. An upload that contains a scan is stored with a keyed
                one-way hash of the address it came from, never the address, so we can count distinct reporters; the hash
                stays in private storage with the upload and is never published. The private completion rollup records
                which address hash and install produced each entry until it is rebuilt. Guild data publishes only through an authorized officer upload. A
                character owner with a verified sharing grant can opt out on the upload
                page; anyone else can ask us by email (below). Uploads build the public database; we never
                sell them. Player rows are not part of the public records. A Polestar Recorder file you choose
                is converted in your browser into NPC positions, quests, loot, dungeon entrances, boss encounters and treasures; its character names, realms,
                session names and notes are not sent. Its install id is made by our server from a keyed hash of
                the character and one of the address the upload came from, and the upload keeps a keyed hash of
                the address like a scan does. Neither is published.
              </li>
              <li>
                <strong>Census (optional):</strong> on in a new install of the addon,
                which says so once in chat; an install from before the census keeps it
                off until you type <code>/everloot census on</code>.{" "}
                <code>/everloot census off</code> stops it and deletes its rows from your
                file. It leaves your computer only if you allowed it in the Everloot
                Desktop App (a box on its setup screen and a switch in its settings) or
                send your file from the upload page. It records race, class,
                level and faction for your own characters, with the realm name, and for
                players near you: ones you target, mouse over or group with, and ones the
                game shows a nameplate for (your own nameplate settings decide which
                players get one). It never reads another
                player&apos;s name, guild, gear or position. Before anything is stored,
                the game&apos;s id for each character is replaced with a keyed one-way
                hash, and only the number of the server the character is on is kept
                from it. Census rows are never published one by one. We show counts
                only, and only when a count covers at least 10 characters reported by
                at least 3 installs. The separate players module is different: when you
                turn it on with{" "}
                <code>/everloot players on</code>, it does read names and guilds, and
                what it collects is described next.
              </li>
              <li id="player-pages">
                <strong>Player pages (optional for uploaders, public for characters):</strong> if you
                turn on <code>/everloot players on</code> in the game, the addon records the name,
                realm, race, class, level and guild of your own characters, and of players you
                target, mouse over or group with, and the day it saw them. It never records where a
                player is, what they wear or what they do. You send these rows only from the upload
                page, after a preview, or from the Everloot Desktop App if you turn on{" "}
                <em>Send the player pages with the uploads</em> in its settings. We keep one row per
                character, the newest, and show it on a
                public page you can find by searching for the name. The row says nothing about who
                reported it, and we delete it 90 days after the character was last seen. The players
                it names have not been asked. Anyone can have a character hidden, without an
                account, on the{" "}
                <Link href="/players/opt-out">hide form</Link>; a hidden character is deleted and not
                recorded again. If you play a character and do not want a page, hide it. You can also
                email{" "}
                <a href="mailto:hello@everloot.app">hello@everloot.app</a>.
                {" "}The same module also records your own guild&apos;s boss kills: the guild, the realm, your
                faction, the boss and the time, with no names. If the site has guild pages on, a kill is shown on
                the guild&apos;s page once two players&apos; uploads report it, and a guild page lists the
                characters seen in that guild, labelled as sightings, not the game&apos;s member list. A
                character&apos;s page shows its guild the same way, with what the guild&apos;s officers published
                about that character: its rank, the loot they gave it and whether it was at their last raid. Anyone can
                hide a guild, without an account or an officer rank, on the{" "}
                <Link href="/guilds/hide">guild hide form</Link>; its kills are then not kept. Its characters
                keep their own pages, which the character hide form covers.
              </li>
              {armory && <li id="armory">
                <strong>Armory (public, from Blizzard):</strong> the armory pages show WoW: Forever characters and guilds as
                Blizzard&apos;s API gives them: a character&apos;s name and surname, level, race, class, faction, ruleset,
                guild, last login day, equipped items, item level, honorable kills and PvP rank, and a guild&apos;s name,
                faction, size and member list. We work out an item level and a Gear Score from the gear. We find characters
                through the guild names the addon has seen, guild rosters and the add form. Each row is read again within
                20 days, deleted when Blizzard no longer knows the character or guild, and never kept more than{" "}
                {ARMORY_KEPT_DAYS} days after its last read. It is shown only on our armory pages: it is not in the public
                records, the API or any export. The players it names have not been asked. Anyone can hide a character,
                without an account, on the <Link href="/armory/hide">armory hide form</Link>. Once we confirm the
                hide, new visits to the armory leave the character out. We delete its stored data right away. If some of it
                is in use at that moment, we try again during our hourly cleanup. We leave it out of future
                updates from Blizzard. If an update was already running when you hid it, that update may still ask Blizzard
                about your character, but we don&apos;t save the answer.
              </li>}
              {pulls && <li id="boss-pulls">
                <strong>Boss pulls (on for uploaders, private):</strong> after each boss pull in a dungeon or raid,
                the addon records each member of your group by name and realm, with their class, their role (the
                group role the game shows, or a guess from their healing and damage, marked as a guess) and the
                damage, healing, damage taken and deaths the game&apos;s own damage meter showed, with the boss, kill
                or wipe and how long it took. It never reads their gear, guild, position or chat. It is on in the
                addon, which says so once in chat; <code>/everloot pulls off</code> stops it and deletes those rows
                from your file. You send them from the upload page, after a preview, or from the Everloot Desktop
                App. We keep them privately for a year after we receive them and show them nowhere; they are not in
                the public records. The players they name have not been asked. Anyone can have a character hidden,
                without an account, on the <Link href="/players/opt-out">hide form</Link>: it is deleted from every
                stored pull and left out of later uploads.
              </li>}
              <li>
                <strong>Cookies:</strong> an essential login cookie if you sign in (plus a
                short-lived one, 10 minutes, that holds the sign-in state while you are at
                Battle.net), and your cookie choice, which is saved in your browser. Optional analytics
                cookies are off unless you accept them. There are no advertising cookies.
              </li>
            </ul>
          </Section>

          <Section id="analytics">
            <p>
              We may use the following, and only while they are configured. Anything
              that sets cookies or stores an identifier in your browser loads only
              after you accept analytics in the cookie banner.
            </p>
            <ul>
              <li>
                <strong>Google Search Console and Bing Webmaster Tools</strong> show us
                how our pages appear in search. They place a verification tag in the
                page and collect nothing from your visit.
              </li>
              <li>
                <strong>Cloudflare Web Analytics</strong> counts page views and page
                speed without cookies. It does not run if your browser sends Do Not
                Track or Global Privacy Control.
              </li>
              <li>
                <strong>PostHog</strong> (consent required) records which features are
                used, such as a search or an upload finishing. We send no search text,
                names or file contents, and session recording is off.
              </li>
              <li>
                <strong>Google Analytics</strong> (consent required) measures page views
                and visits using cookies.
              </li>
              <li>
                <strong>Metricool</strong> (consent required) measures visits and the
                pages viewed. Its tracker receives the page URL, referrer and browser
                window size. Metricool states that this tracker uses no cookies.
              </li>
            </ul>
          </Section>

          <Section id="advertising">
            <p>
              Everloot shows no ads and loads no advertising script, so no ad network
              receives your visit and nothing here sets advertising cookies.
            </p>
          </Section>

          <Section id="choices">
            <p>
              You can accept or reject optional cookies in the banner and reopen Cookie
              preferences from the footer on any page. The choice is stored locally.
              The banner covers analytics; rejecting it loads none of the analytics
              scripts. If an optional script already loaded,
              withdrawing consent reloads the page without it and deletes the
              Google Analytics and PostHog cookies and stored keys it set on this
              site where your browser allows. Cloudflare Web Analytics, which sets
              no cookies, is the one tool that runs without a choice; it is skipped
              when your browser sends Do Not Track or Global Privacy Control. You can
              also clear local storage through your browser settings.
            </p>
          </Section>

          <Section id="rights">
            <p>
              Wherever you live, you can ask us what we hold about you, have it
              corrected or deleted, object to or restrict how we use it, and withdraw
              a consent you gave. Email{" "}
              <a href="mailto:hello@everloot.app">hello@everloot.app</a>{" "}
              and say which of these you want. Where we need to be sure the request
              is yours, we may ask you to send it from the address tied to your
              request or to prove the sharing grant or install id involved. We answer
              within a month. If you are in the EEA or the UK you can also complain
              to your data protection authority.
            </p>
            <ul>
              <li>
                <strong>Sharing grants</strong> for named records can be withdrawn
                on the upload page at any time, without emailing us.
              </li>
              <li>
                <strong>API keys</strong> are revoked and deleted on the Connect page.
              </li>
              <li>
                <strong>Saved builds and characters</strong> are deleted, and short links turned
                off, on My builds.
              </li>
              <li>
                <strong>Your profile</strong> is changed, cleared or made private again on Settings.
              </li>
              <li>
                <strong>Linked characters</strong> are unlinked, and their public pages turned on or off, on
                your Settings page.
              </li>
              <li>
                <strong>Synced data</strong> is turned on and off, and each section shown or hidden, on your
                Settings page.
              </li>
              <li>
                <strong>Chat projects and account chats</strong> are downloaded or deleted in
                Chat&apos;s All chats view.
              </li>
              <li>
                <strong>Uploads</strong> you ask us to remove are deleted, and the
                next rollup rebuild removes anything derived from them.
              </li>
            </ul>
          </Section>

          <Section id="retention">
            <ul>
              <li><strong>Login cookie:</strong> at most 30 days after your last visit, or until you sign out.</li>
              <li><strong>Cookie choice:</strong> in your browser until you clear it or change it.</li>
              <li><strong>Battle.net Account ID and BattleTag:</strong> until you ask us to delete your account.</li>
              <li><strong>Account email, name and password hash:</strong> until you ask us to delete your account. Unused confirmation and reset links expire after one hour.</li>
              <li><strong>API key usage counts:</strong> {USAGE_KEPT_DAYS} days. A revoked key and its counts: {REVOKED_KEPT_DAYS} days after revocation, or at once when you delete it.</li>
              <li><strong>Saved builds and characters:</strong> until you delete them or your account.</li>
              <li><strong>Chat projects, account chats, notes and saved entries:</strong> until you delete them, clear them in Chat or delete your account.</li>
              <li><strong>Handle, display name, status and profile choices:</strong> until you change them or delete your account. A status with a clear-after time stops showing at that time.</li>
              <li><strong>Linked characters and their page settings:</strong> until you unlink the character or delete your account. Used and expired link codes are cleared when you make a new code a day or more later, and with your account.</li>
              <li><strong>Synced character data:</strong> the newest capture of each category, until you turn that category off, unlink the character or delete your account.</li>
              <li><strong>Rate-limit hashes:</strong> a short time, long enough to enforce the limit (a day for Chat&apos;s free model), then discarded.</li>
              <li><strong>Uploads:</strong> until you ask us to remove them. They are the public database.</li>
              <li><strong>Census rows:</strong> as long as the upload they came in, and removed with it. They hold the character&apos;s hash, never its id, and a one-way hash of the address they came from, never the address. They are only ever published as counts.</li>
              <li><strong>Upload address hash:</strong> as long as the upload it belongs to. The completion rollup keeps its link between an address hash and an install until the rollup is next rebuilt.</li>
              <li><strong>Player rows:</strong> 90 days after the character was last seen. A hidden character is deleted at once and is not recorded again.</li>
              <li><strong>Launch-notification email:</strong> until you ask us to remove it.</li>
            </ul>
          </Section>

          <Section id="children">
            <p>
              Everloot is not directed at children under 13 and we do not knowingly
              collect personal information from them. If you believe a child has
              given us some, email us and we will delete it.
            </p>
          </Section>

          <Section id="contact">
            <p>
              Questions? Email{" "}
              <a href="mailto:hello@everloot.app">
                hello@everloot.app
              </a>
              .
            </p>
          </Section>
        </Prose>
      </ReadingLayout>
    </article>
  );
}
