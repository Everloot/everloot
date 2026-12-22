import type { Metadata } from "next";
import Link from "@/components/Link";
import { Callout, C, H2, List, P, Step, Steps, Table, docLink } from "@/components/docs/blocks";
import { CodeGroup } from "@/components/docs/DocsClient";
import DocPage from "@/components/docs/DocPage";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Install the Everloot addon",
  description: "Download the Everloot addon, put it in the AddOns folder for WoW: Forever, check it is running, use its slash commands and update it.",
  path: "/docs/guides/addon",
});

export default function Page() {
  return (
    <DocPage href="/docs/guides/addon">
      <P>
        The addon is the part of Everloot that runs inside the game. It records what you see while you play and saves
        it to a file on your computer. It only uses the game&apos;s addon interface and never plays your character. It is
        free and open source under the AGPL-3.0.
      </P>
      <Callout kind="note">
        <p>
          The addon is a beta. It has passed automated checks, but testing in the WoW: Forever client is still pending.
          Keep a backup of your save file.
        </p>
      </Callout>

      <H2 id="install">Install it</H2>
      <Steps>
        <Step title="Download the zip" id="download">
          <P>
            Open the <Link href="/addon" className={docLink}>downloads page</Link>. It lists the current addon version, the
            file size and the SHA-256 checksum, so you can check the file is the one we published.
          </P>
        </Step>
        <Step title="Quit the game" id="quit">
          <P>Close WoW: Forever before you move any files.</P>
        </Step>
        <Step title="Extract the zip" id="extract">
          <P>The zip holds one folder, named <C>Everloot</C>.</P>
        </Step>
        <Step title="Move the folder into AddOns" id="move">
          <P>
            Put the <C>Everloot</C> folder in <C>Interface/AddOns</C>, inside the folder of the game version you play,
            which sits under <C>World of Warcraft</C>.
          </P>
          <div className="mt-6">
            <CodeGroup
              tabs={[{ label: "Folder", lang: "text", code: "World of Warcraft/<game version>/Interface/AddOns/Everloot" }]}
            />
          </div>
        </Step>
        <Step title="Start the game and check it is on" id="enable">
          <P>At the character screen, open the AddOns list and check Everloot is ticked. Then log in.</P>
        </Step>
      </Steps>

      <H2 id="check">Check it is running</H2>
      <P>When Everloot loads it prints its status in chat. You can print it again at any time:</P>
      <div className="mt-6">
        <CodeGroup tabs={[{ label: "In game", lang: "text", code: "/everloot status" }]} />
      </div>
      <P>
        The first line gives the addon version. Below it is one line for each part of the addon, saying whether it is
        ready or off, and how many rows of each kind it has recorded. If your client lacks something a part needs, the
        addon switches off only that part and says so there.
      </P>

      <H2 id="window">The Everloot window</H2>
      <P>
        Left-click the minimap button or type <C>/everloot window</C> to open it. If you close it, use either again to
        reopen it. Hover the minimap button to see what its clicks do; right-click it or type <C>/everloot options</C> for settings.
        Typing <C>/everloot</C> on its own opens the planner workspace instead.
        Drag the grip at the bottom right of the window to resize it, or right-click the grip to reset its size.
      </P>
      <List>
        <li><strong>Home</strong>: your characters, their gold, level, professions, last seen time and raid lockouts while the completion tracker is on, with realm and account totals, this week&apos;s gold in and out and the gold per hour session.</li>
        <li><strong>Gold</strong>: Overview shows gold by character and realm and the last 30 days; Ledger lists money events; Sales lists auction sales; Session shows gold per hour.</li>
        <li><strong>Market</strong>: shared prices for your auction house, with item search, categories and Deals, readable away from the auctioneer. Each page names the realm and auction house and says how old the prices are.</li>
        <li><strong>Collection</strong>: achievements, reputation, titles, dungeon and raid progress and quest chains. Enable it with <C>/everloot completion on</C>, then <C>/reload</C>. Achievements, reputation and completed quests are read from the game, never recorded.</li>
        <li><strong>Professions</strong>: profession ranks and recorded recipes by difficulty colour, with Crafting costs and a reagent list you can add to your shopping list.</li>
        <li><strong>Settings</strong>: opens the addon&apos;s settings, including the switches and the row counts under What you&apos;ve added.</li>
      </List>
      <P>
        The character roster (<C>EverlootDB.roster</C>) and gold ledger (<C>EverlootDB.ledger</C>) live only in your
        SavedVariables file and are never uploaded. The roster holds characters you log in with; the ledger holds money
        events, auction sales and daily closing gold. Nothing in the window uploads anything, and recording continues when it is closed.
      </P>
      <P>
        The <strong>Everloot window</strong> switch in settings turns the window off; the minimap button then opens the
        planner workspace. Turn the switch back on to use the window again. The <strong>Minimap button</strong> switch
        hides the button after <C>/reload</C>; <C>/everloot window</C> still works while the window is enabled.
      </P>
      <P>
        Every install is asked which features to use. <C>/everloot setup</C> asks again: <strong>Everything</strong> enables
        the window and other features; <strong>Collect data only</strong> keeps recording and auction scans but turns off
        the window, minimap button and helpers; <strong>Choose myself</strong> opens settings without changing your switches.
        Apply changes with <C>/reload</C>. The census, player names, addon list, completion tracker and inventory snapshots
        keep their own switches.
      </P>

      <H2 id="commands">Slash commands</H2>
      <P>
        Most commands start with <C>/everloot</C>. Typing it on its own opens the planner workspace, the Talents and
        Raid tabs. Left-click the minimap button for the Everloot window; right-click it for settings. These are the
        commands the addon has:
      </P>
      <Table
        head={["Command", "What it does"]}
        rows={[
          [<C key="window">/everloot window</C>, "Opens or closes the Everloot window, the same as a left-click on the minimap button."],
          [<C key="market">/everloot market</C>, "Opens the window's Market page: shared prices for your auction house, item search and Deals, away from the auctioneer too."],
          [<C key="a2">/everloot options</C>, "Opens the addon's settings page, with a switch for each part and what it records. A right-click on the minimap button does the same."],
          [<C key="setup">/everloot setup</C>, "Asks again which parts to use: everything, collecting data only (for players who keep Auctionator or other addons), or choosing switch by switch. Every install is asked once."],
          [<C key="planner">/everloot planner [talents|raid]</C>, "Opens the matching planner tab. Copy a plan on the website with Copy for addon, paste it here and choose Import."],
          [<C key="a3">/everloot buttons off</C>, <>The drawer starts off for new installs; existing players keep their setting. Stops gathering other addons&apos; minimap buttons into the Everloot button (hover the crest to open them). They return to the minimap after <C>/reload</C>; <C>buttons on</C> gathers them again.</>],
          [<C key="a">/everloot status</C>, "Prints the version and your install id, each part of the addon and how many rows it holds."],
          [<C key="b">/everloot version</C>, "Prints the addon version."],
          [<C key="flight">/everloot flight on|off</C>, <>The flight path bar starts on. Before your first trip on a route it shows InFlight's measured time for the route, or an estimate from the route's length in the game files; after that it uses your own confirmed arrivals. The flight map's destination tooltips show the same time. Off hides it immediately; on applies after <C>/reload</C>.</>],
          [<C key="c">/everloot auctions off</C>, <>Turns off auction capture, which is on in a new install. <C>auctions on</C> turns it back on. Type <C>/reload</C> to apply either.</>],
          [<C key="d">/everloot scan</C>, "At the auction house, starts a full scan, like the Scan this house button. At most one scan every 15 minutes, and nothing scans until you ask."],
          [<C key="d2">/everloot scanprompt off</C>, <>Stops the small Scan prices for Everloot prompt that shows when you open the auction house. <C>scanprompt on</C> brings it back. The button and <C>/everloot scan</C> still work.</>],
          [<C key="deals">/everloot deals</C>, <>Opens Deals in the Everloot tab at the auction house, or on the window&apos;s Market page anywhere else: items in your latest scan at least 40% under this house&apos;s market value, saving 10s or more each after the cut. <C>deals off</C> hides the page and <C>deals on</C> brings it back, each after <C>/reload</C>.</>],
          [<C key="d3">/everloot vendor on</C>, <>At a merchant, sells grey items and repairs with your own gold, never the guild bank. <C>vendor off</C> stops both.</>],
          [<C key="d4">/everloot mail on</C>, <>Adds a Collect all button at the mailbox that takes money and items from auction letters only, never cash on delivery. <C>mail off</C> removes it.</>],
          [<C key="where">/everloot where [item link|item id|NPC name]</C>, "Lists drops, vendors and NPC locations from your own saved sightings only. Shift-click an item link, give its id, or an exact NPC name (case-insensitive). Counts are recorded loot windows, not quantities or drop rates."],
          [<C key="e">/everloot price [item]</C>, "Prints the price of an item. Shift-click an item into the command, or give its item id."],
          [<C key="bagcheck">/everloot bagcheck [bags|bank]</C>, "Copies item IDs and quantities with Local inventory snapshots enabled. Open the bank first for bank contents, then paste the code in Inventory Value."],
          [<C key="e2">/everloot gph start</C>, <>Starts a gold per hour session in a small window. <C>gph pause</C>, <C>gph stop</C> (saves it), <C>gph reset</C>, <C>gph show</C> (or <C>gph</C> alone), <C>gph hide</C>, <C>gph history</C> (the last five) and <C>gph cut on|off</C> (the 5% auction cut). Sessions stay in your file and are never uploaded.</>],
          [<C key="livegold">/everloot live-gold on</C>, <>Tries a local gold balance feed for Desktop Chat during this session. It needs Gold on and the game&apos;s logging API, and stays on this computer. <C>live-gold off</C> stops it; it is off again after a logout or reload.</>],
          [<C key="f">/everloot completion on</C>, <>Turns on the completion tracker, which reads your achievements, reputation, titles and completed quests. <C>completion</C> reads now; <C>completion off</C> turns it off and deletes every row it wrote.</>],
          [<C key="tracker">/everloot tracker [on|off]</C>, "Shows or hides the profession cooldown tracker panel under the minimap; on and off set it. The same as Cooldown tracker on the window's Professions page."],
          [<C key="report">/everloot report</C>, <>Opens the Report a problem window: the addon version, client build, realm and which parts loaded, in a box to copy and paste into the <Link href="/report" className={docLink}>report form</Link>, which needs no account. Never a character name. The Settings page and the Home page have the same button.</>],
          [<C key="training">/everloot training</C>, <>Opens Class training: the skills your class trainer listed that this character can now train and doesn&apos;t know, their total cost and the trainer you last saw. Visit your class trainer once first. After a level-up it opens by itself once combat ends. Nothing is uploaded.</>],
          [<C key="g">/everloot census off</C>, <>Turns off the census, which is on in a new install and counts race, class, level and faction, never a name. It deletes every row the census wrote. <C>census</C> says whether it is on; <C>census on</C> turns it back on.</>],
          [<C key="g2">/everloot players on</C>, <>Turns on the players module, the one part that records other players&apos; names: name, realm, race, class, level and guild of characters you target, mouse over or group with. Its rows are sent from the upload page, or by the <Link href="/docs/guides/desktop" className={docLink}>Desktop App</Link> while its player pages setting is on, and can appear on <Link href="/docs/guides/privacy#player-pages" className={docLink}>player pages</Link>. <C>players</C> says whether it is on; <C>players off</C> turns it off and deletes every row it wrote.</>],
          [<C key="g3">/everloot pulls on</C>, <>In the builds that carry it, records a summary of each boss pull. <C>pulls</C> says whether it is on and how many pulls it holds; <C>pulls off</C> turns it off and deletes every pull.</>],
          [<C key="h">/everloot addons on</C>, <>Records the list of your installed addons. <C>addons off</C> stops it and deletes every recorded addon row.</>],
          [<C key="h2">/everloot link &lt;code&gt;</C>, <>Links the character you are playing to your everloot.app account with the code the site shows you. <C>link</C> says how many links this file holds; <C>link clear</C> deletes them.</>],
          [<C key="i">/everloot talents</C>, "Prints your talent build for each spec group, with a share code."],
          [<C key="j">/everloot plan &lt;share code&gt;</C>, <>Loads a plan from the <Link href="/tools/talents" className={docLink}>talent calculator</Link> and shows it beside the talent window. It is display only. <C>plan</C> reopens the panel and lists your saved plans, <C>plan &lt;number&gt;</C> loads one of them, <C>plan hide</C> closes the panel and <C>plan clear</C> forgets it.</>],
          [<C key="k">/everloot raid</C>, <>Lists the raid buffs missing from each group in your raid. <C>raid code</C> gives a link that opens the raid in the <Link href="/tools/raid" className={docLink}>raid builder</Link>.</>],
          [<C key="l">/everloot selftest</C>, "Checks that the talent calls the addon relies on work in your client, and prints PASS, FAIL, SKIP and INFO lines."],
          [<C key="m">/ask &lt;question&gt;</C>, <>Stores a question of up to 500 characters. The answer shows in chat after you <C>/reload</C>, once the <Link href="/docs/guides/desktop" className={docLink}>Desktop App</Link> has fetched it.</>],
        ]}
      />
      <Callout kind="tip">
        <p>
          In a new install, auction capture and the census are on. The census says so once in chat; an install from
          before the census keeps it off. Addon releases after 0.3.23 also turn the players module on in a new install
          and say so once; an install from before keeps its choice. The completion tracker is also on in a new install;
          an older install keeps its choice. Your own boss kills sync through the Desktop App for linked characters
          and appear publicly on character and guild pages and rankings. The installed addon list stays off until you turn it on. Nothing in the addon buys, bids on or posts anything at the auction house.
        </p>
      </Callout>

      <H2 id="auction-house">At the auction house</H2>
      <P>
        The addon adds an <strong>Everloot</strong> tab after Blizzard&apos;s tabs. Click <strong>Scan this house</strong>{" "}
        for a full scan. The tab shows the scan cooldown, whether the last scan is in your save file yet, a{" "}
        <strong>Share now</strong> button that reloads the game so the file is written and the Desktop App can send it,
        and a price lookup. If the tab cannot be added, an <strong>Everloot scan</strong> button takes its place.
      </P>
      <P>
        The <strong>Shopping list</strong> button on the tab shows your shopping lists: items with how many you want and
        the most you will pay each. Add items by name, id or shift-click, or a recipe&apos;s reagents from the
        Professions tab of the Everloot window. Each row shows the market value from your price file and how old it is.{" "}
        <strong>Search</strong> looks up one item each time you press it, and you buy from Blizzard&apos;s Buy tab
        yourself. Lists stay in your save file, up to 10 lists of 50 items, and are never uploaded.
      </P>
      <P>
        When a scan is allowed, opening the auction house also shows a small <strong>Scan prices for Everloot</strong>{" "}
        prompt, once per visit. One click scans. It never scans by itself, and <C>/everloot scanprompt off</C> hides it
        for good.
      </P>

      <H2 id="update">Update the addon</H2>
      <P>
        Quit the game, download the newer zip from the <Link href="/addon" className={docLink}>downloads page</Link>, and
        replace the <C>Everloot</C> folder in <C>Interface/AddOns</C> with the new one. Your collected data is not in that
        folder. It is saved in <C>WTF/Account/&lt;account&gt;/SavedVariables/Everloot.lua</C>, so replacing the addon does
        not remove it.
      </P>
      <P>
        If you use the Desktop App, its Addon page shows your installed version against the latest release and can
        install or update the addon for you.
      </P>

      <H2 id="next">Next</H2>
      <List>
        <li>Send what the addon collected: <Link href="/docs/guides/upload" className={docLink}>upload your data</Link>.</li>
        <li>Have it uploaded after every logout: <Link href="/docs/guides/desktop" className={docLink}>the Desktop App</Link>.</li>
        <li>See what an upload carries and what is published: <Link href="/docs/guides/privacy" className={docLink}>privacy and your data</Link>.</li>
        <li>Something not working: <Link href="/docs/guides/troubleshooting" className={docLink}>troubleshooting</Link>.</li>
      </List>
    </DocPage>
  );
}
