# Changelog

All notable changes to Everloot, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
The addon is versioned (`0.3.x`, tagged `addon-vX.Y.Z`) and so is the desktop app (tagged `desktop-vX.Y.Z`). The site and the knowledge base deploy from
`main` and have no version number, so their milestones are listed by date at the bottom. Site and MCP
server changes under Unreleased are already live on everloot.app; Unreleased means not yet in a tagged
addon or desktop release.

This file was started on 2026-10-17 from the merged pull requests and commit history. Addon releases
from 0.3.0 on have a GitHub release page with the zip and its `SHA256SUMS`; `0.2.1` is the first addon
build that has a zip in the repository. Earlier builds have none.

## [Unreleased]

Pull requests merged to `main` are listed in the nightly pre-releases until the next tagged release.

### Added
- Addon: the farm helper opens with suggested farms: what each ore and herb sells for on your own auction house after its cut, and the zones where it is found. The highest price comes first, and each price shows its source, its age and how many were listed. Zones are your own spots, or zones that three or more installs reported. The list is short for now: six ore zones, copper to iron, and no herb zone yet.
- Addon: the farm helper lists your zones by your own gold per hour, with the time each number rests on, and shows the same number below a zone in suggested farms. It uses your finished sessions on this realm. New sessions measure each zone apart; an older session counts when it covered one zone, and is left out when it covered several. Nothing is uploaded or shared.
- Addon: a Farm helper button on the Gold tab's Session page opens the farm helper. Choose Mining or Herbs, press Pick beside a zone, then Start, all in that window. It names the farm you picked and, when you are elsewhere, the zone to go to. Each character keeps its own pick, which is still there after a reload and is never uploaded or shared.
- Addon: while a gold per hour session runs, the farm helper shows an arrow to your next ore or herb spot, with its name and distance. It uses the spots of the farm you picked, or of the zone you are in when none is picked, and takes the one that has waited longest for the way there. After you mine a spot, or reach it and find it empty, the arrow moves on. The window names the same spot below the session's numbers. There is no arrow in a dungeon or raid, or outside the picked farm. Where the game does not say which way you face, the direction is given in words. Drag the arrow to move it; it stays where you put it. The Arrow button in the window turns it off. It never moves you, targets or gathers.
- Addon: while a gold per hour session runs, the farm helper marks your ore and herb spots on the world map and on the minimap, each kind in its own colour. They are the spots the arrow uses: those of the farm you picked, or of the zone you are in when none is picked. The minimap marks follow its zoom and, when the minimap turns with you, your facing; a spot outside the minimap is not shown. There are no marks in a dungeon or raid, and none on the minimap while it turns and the game does not say which way you face. On the Helpers settings page you can turn each of the two off and choose one size and one opacity for both. The marks never move you, target or gather.
- Site: connecting ChatGPT or Claude from an account with no linked character now lists the in-game steps to link one and explains that the request ends after 15 minutes, so the player connects again from the assistant once the character is linked.
- Site: the Connect AI window and Settings show the ways to get AI answers side by side: Everloot's free AI or your own API key, in English and Spanish. When free AI reaches a limit, a line above the question box says why, and Everloot search keeps answering. An API key typed into the question box is not sent.
- Desktop App: the local stdio MCP connector can now read the character sheet, gold and craft-or-sell answers with `--allow-character`, and the full bags and bank plus ranked sell advice with `--allow-inventory`. Craft-or-sell compares the product with its materials after the house cut and adds the character's own sales. Material counts on hand appear only when bags and bank are also approved.
- Site: the ChatGPT and Claude character tools now declare the shape of each answer, so MCP clients receive it as structured data as well as text.
- Site: Glint can suggest a follow-up in the empty question box. Space or the suggestion button fills the draft for editing.
- Site: with bags and bank shared, ChatGPT and Claude can ask what to sell: Everloot ranks the character's saved bags and bank by public auction value on its realm, in its faction's house and the neutral one, with each value's scan day and reporters. Items with no public value are listed as unpriced, never as zero.
- Site: the ChatGPT and Claude connector at /mcp/character answers game questions from the whole knowledge base and, after sign-in, reads the character you approve. On the consent page you choose its character sheet (gear, talents, professions, gold, quests, attunements, lockouts and more), its bags and bank, or both. Turning off bag and bank sync removes only that part, and Assistant connections shows what each connection can read.
- Site: an opt-in hosted character connector lets ChatGPT and Claude sign in to Everloot and read dated bag and bank counts for one item on one approved character. Revoke connections from Account settings.
- Desktop App: look up saved stock by exact item name, check active owned auctions, see the saved hearthstone and zone, and open a known active quest's attunement route. Local raid answers cover Onyxia, the Barrow Deeps and Hyjal Summit.
- Desktop App: a local stdio MCP connector exposes one item's dated bag and bank counts for one approved character. Combat Reports include the selected player's longest recorded interval between successful casts.
- Desktop App: select a character in Chat to check saved stock and capture times, see gold and paid auction receipts, rank craft margins using actual sales, or compare recorded farming zones. These answers stay on this computer. Onyxia readiness includes a dated fire-resistance check when available.
- Desktop App: Combat Reports can hide player names in the local view.
- Site: Chat and the Desktop guide link to no-account sample answers for crafting and Onyxia. Authorized character MCP tools can return a single item's dated bag and bank counts.
- Site: the guild board's unfiltered page reads only the snapshot's timestamp instead of the whole corpus, so opening a cold board no longer waits on every upload; the form now asks for a guild and realm there instead of showing the pending empty-state.
- Site: the Barrow Deeps and Hyjal Summit show Blizzard’s entry facts on the raids card and on their database pages: level, raid size, location, no named attunement (unverified until players enter) and the weekly reset, each linked to its source.
- Addon: Characters has Details and Progression views with all 20 equipment slots, durability, local stock, quests and saved lockout encounters. Confirmed empty lockout captures replace the previous list.
- Desktop App: character views show saved details and progression, including the condition of each equipment slot. With both the local capture switch and the website grant enabled, Desktop can send the linked character's bag and bank counts privately.
- Site: linked characters have private Details and Progression views with dungeon boss checklists, a tracked attunement score, exact lockout resets, and the active quests and collected mounts Blizzard reports. With the appropriate switches enabled, owners and their scoped tools can see equipment condition and separately opted-in inventory.
- Site: the delivery-cost calculator lists every Waylaid Crate in the current game files and fills in its material bundles when you pick one. Prices, the coin reward and Favor stay blank for you to enter.
- Addon: Dungeon recording can ask at entry, start automatically with Advanced Combat Logging, or wait for a click in the Everloot window. The minimap indicator opens run controls. Settings has search and a Near Chat range badge preset.
- Desktop App: Reports opens the latest combat log, detects a unique recording character, and groups matching boss pulls into saved dungeon runs. The group report stays local.
- Site: The linked character's private Combat Log shows their own synced boss, arena and World PvP summaries. The owner can pause or delete that history.
- Site: level-60 Armory characters of any class can find gear alternatives for each equipped armor slot, unranked, beside Blizzard's tooltip of what they wear. Old headgear links open the head slot.
- Site: compare two items and open a level-60 Mage's equipped headgear beside an eligible alternative from the Armory. Item sources, recipe shopping lists and realm-specific auction prices are available when recorded.
- Site: compare alternative material bundles and estimate the cost of filling a crate or completing a writ after its reward.
- Site: open a Forever build in Changes to see its published talent spell values by class.
- Site: Forever build cards on the Changes page will list the spells a new build changed, starting with the next build after 1.60.1.71309, and each spell's page says which parts changed, such as its cooldown, cost or range.
- Addon: hover the Golden Scale Gauntlets writ to see its quest status for the current character.
- Addon and Desktop App: `/ask Am I ready for Onyxia?` checks the asking character's Drakefire Amulet and tracked attunement step. The answer uses the local observation and links to the matching checklist.
- Desktop App: choose a character in Chat to check Onyxia entry and durability, find quest turn-ins and objective counts, open a comparison for equipped gear, or check crafting shortfalls. These answers use dated saves on your computer and stay out of model requests.
- Desktop App: combat reports show your damage per second across a timed pull and separate pet damage when the log identifies ownership.
- Site: the private linked-character tool can report dated Armory, gear, lockout, inventory and combat sources when the appropriate grants and tools are enabled.
- Site: the world map draws each flight's real path from the game files, both ways, and a Flight time picker in the sidebar names the time (at the addon's 30 yards a second), the cost and the chain of flights between two flight masters, drawn on the map and kept in the address as from= and to=; zone pages gain a Flights tab with the direct flights from their flight masters.
- Site: the world map draws where the mobs are and where the herbs, veins and fishing spots are: a layer chooser in the sidebar colours each zone in squares 2% of its map wide, each shown once 3 sightings from 2 installs fall in it, with a legend of the counts, a level filter for the mobs and the count and the three most seen names on hover; the layer and level are in the address, and the zone pages list the fullest squares of each level band with a link to the map. The counts are built by the stored-views job beside the map pins.
- Site: zone pages and the zone list show each zone's level range as "Levels 20–30 (from 142 creatures seen)" or "Levels unknown yet": the lowest and highest level of the creatures players saw there, as 3 installs agree on them, since the game files give Forever's zones no range. The list sorts by it, and the world map names it in the hover readout and beside the zone in focus.
- Site: realm names read short wherever a player reads them, as the addon shows them: "CAMWOW US1 Realm 4 PvP" is "Realm 4 PvP" and "CAMWOW US1 Realm 9 RPPVP" is "Realm 9 RP-PvP" on the auction house pages, realm pickers, armory, character, guild and rankings pages, the gold ledger, the daily report, chat answers and the Desktop App; addresses, keys and stored rows keep the full name.
- Site: a quest page shows its objectives, the experience, money and reputation a turn-in gives (the faction named from player reports or the game files, else by id) and the item players used to start it, confirmed, beside the game files' own unconfirmed entry, each once 3 installs agree, as the page's other facts.
- Site: the addon download page links to the in-game screenshot gallery and identifies the official CurseForge listing in its structured data and AI reference files.
- Site: /report takes a problem report without an account: where it happened, which tool (a list generated from the addon feature inventory), what happened, how to repeat it, the addon's report block or the page, and an optional email that stays private; each report becomes a public GitHub issue labelled player-report and tool:<slug> within about ten minutes, which the Discord bridge then mirrors into #help. The footer, the Report a bug dialog, /contact and the wrong-data guide link it.
- Desktop App: the Report a bug button offers the site's report form first, with the app version filled in, beside the GitHub form and the diagnostics copy.
- Site: the rankings hub puts its character and guild boards up front. Comparison bars show each displayed value against its board's leader and keep ranks, ties and exact values visible.
- Site: the census leads with the observed sample, faction balance and daily activity. Class and race charts link to their filters and keep the rounded counts available in tables.
- Site: search and its suggestions answer Artisan Cooking and December raid prep queries. Cooking shows the shared quest, materials and faction routes. The raid list links preparation for all three raids, and observation uploads link back to database coverage.
- Site: a reviewed guide at /guides/disenchant-or-sell, Should I sell this green or disenchant it?, compares selling a green with selling its disenchanting materials on the chosen auction house after the house's cut, lists each green band's recorded yields with averages, and is linked from the Guides hub and the sitemap.
- Site: a gathering-for-gold cheat sheet at /guides/gathering-for-gold links each gathering page, lists every herb with the selected auction house's current prices, and gives the auction cut. It stays a draft, out of search and unlinked, until it is reviewed.
- Site: the dungeon and raid list opens with the three raids of December 9, linking Onyxia's Lair and naming the Barrow Deeps and Hyjal Summit until the raid build adds their pages, and the raid buff planner links the raid list.

- Site: Guild profiles put the roster up front, show featured Gear, PvE, and PvP members, and offer roster charts, tables, and banner presets.
- Site: Armory progression shows illustrated dungeon and raid cards with boss checklists and recorded kill dates.
- Site: Armory profiles show official character renders, dungeon and raid progress, dated leaderboard movement, and Completionist tracking for quests, reputations, achievements, collections, and Onyxia attunement.
- Site: Chat puts the composer first, Settings offers clearer recovery, character profiles surface shortcuts, and Completionist separates public catalog counts from character progress. Header search and tooltips work better with the keyboard and on narrow screens.
- Docs: `docs/PROCESS.md` describes how work enters the project, the gates that need the owner, and the weekly release slot; `docs/labels.md` maps every label; the feature form asks for the player job, evidence and the smallest usable version; `ROADMAP.md` matches what is live.
- Site: item pages say which game build first carried an item (for items new since build 71091) and list what later builds changed about it.
- Site: armory gear cards show Blizzard's item level, armor, stats, Equip lines and set.

- Site: a linked character’s Professions section opens a leveling route with its Armory skill, trained cap, and reputation. The route uses owned materials and shows the requirements for gated patterns.
- Site: recipe shopping plans show the auction break-even price for the chosen route and flag listed prices below it.
- Site: Auction House Activity opens your Everloot sales ledger locally for the same cycles and links from profession recipes and auction item pages. Market timing by item shows AH Ledger asking-price windows and scan coverage.
- Site: all Forever professions have leveling or gathering guides. Crafting guides plan recipes, training stops and a copyable shopping list for your skill range, with optional auction prices. Gathering guides show sourced trainers, zones and materials.
- Site: guild pages link each class count to the roster filtered by class, show the spread of item levels read, and say when rank names are not public; /guilds shows active region and ruleset filters as chips on a phone; the raid planner has a shorter banner and suggests the class that would bring the most missing buffs and debuffs; talent trees say what the next locked row needs, show a tree's role where a class's trees differ, and explain what Save does (#1687).
- Site: quest pages list items that name them as a reward and show the wiki blurb for wiki-titled quests; object pages link their gathering profession and give items per loot window; exploration achievements link their zone and each place; repeated names in the object and item lists say their zone, item level or ID; same-icon rows show the shared icon and drop "Depricated" leftovers (#1689).
- Site: item pages list item level, required level and binding beside the tooltip, link the quests that reward the item and the items its recipe takes, and move "Same icon" below the other relations; realm price charts scale to the trimmed days with a labelled axis and hover values and name the realm as the site shows it; item lists on a phone show active filters as removable chips (#1678).
- Site: zone pages list the quests players file under the zone or its subzones, say how many NPCs the level range comes from, name map dots on hover and focus, and open a short terrain list; the NPC list says "Unnamed NPC", has a Named only toggle and shows level ranges like 5–7; character pages count item-set pieces (3/8) and say why an equal Gear Score matches the item level (#1679).
- Site: item tooltips show how many fit in a stack, and a recipe's tooltip shows the item it teaches underneath, as in the game (#1597).
- Site: zone maps place their flight masters and each one links to its spot on the world map; spell pages name the items a recipe makes and uses, with reagent counts, and link the profession that teaches it with its skill ranks (#1591).
- Site: item set pages show every piece's icon and where players got it (drop, vendor, quest, crafted), and mount and companion pet pages name the spell that teaches or summons them, with its icon and, for a few mounts, the item that casts it (#1593).
- Site: item pages name and link the quest an item begins, and quest pages list the items that start them, from the game files (#1586).
- Site: dungeon and raid pages give the group size and entrance zone, each boss's level, picture and top drops, and one paged loot table for the whole instance; boss pages give the creature's level and page long loot tables (#1579).
- Site: player and guild directories show class icons beside names, a separate race column, region chips, sortable guild columns and a fuller phone line (#1582).
- Site: item pages show the zone each vendor stands in, a recipe's reagents and the skill where it turns yellow and grey, and list vendors first under "Get it from"; the armory talents list sets only numbers in the number font (#1575).
- Site: item drop sources show the zone each creature stands in and sort by drop chance; long drop lists on item and NPC pages show 25 rows a page with a pager and "Show all"; the "Not yet reported" fact lists its missing facts as small tags (#1576).
- Site: faction pages show the eight standings, the parent and sub-factions; title pages say prefix or suffix and show the title on a sample name; quest chain pages draw the chain as numbered steps with agreed levels, start NPC and zone, and the three lists gain those columns (#1566).
- Site: hover cards now lead with what each page leads with: an NPC's level, rank, type, reaction and zone; a quest's level, side, type, category and zone; a spell's rank, cost, range, cast time and cooldown; a zone's territory and creature levels; an achievement's category, side and icon; an object's kind, zones and players' skill (#1568).
- Site: Armory guild rosters show the rank names a guild's officers published, class icons, a sort menu that works on phones, an "At 60 / Below 60" level filter and a level-spread bar above the roster (#1570).
- Site: object pages show the type, the skill players had, the zone and what the object contains; vendor pages show the NPC, reaction, zone, items sold and a full Sells table (#1560).
- Site: class pages are class hubs: talent trees, weapon and armour types by level, a spells-by-level page and links to the class's armory board (#1562).
- Site: /search opens on the best match, groups results by type with "See all", colours names and helps when nothing matches (#1563).
- Site: /database opens on a grid of every entity type with icons, counts and notes, plus recently confirmed facts and the game build (#1564).
- Site: /armory/compare puts two armory characters side by side: talent split, rank badges, the main numbers and all 19 gear slots with item level differences; "Compare with…" on every character page (#1543).
- Site: boss pages link the previous and next boss in the instance's order, show the instance's loading screen when it is uploaded, and give the first synced kill day on the Kills tab (counts only) (#1544).
- Site: item pages say when this build's game files carry no stats for the item and show its sell price (#1545).
- Site: zone pages read like a zone guide: territory side and the agreed creature level range under the name, dungeons, flight masters and counts in the facts, quests first with side colours and NPCs with rank badges (#1548).
- Site: spell pages show a game-style tooltip box (cost, range, cast time, cooldown, school, duration), quick facts, other ranks where the game files link them, and what uses the spell: items, item sets, mounts and companions (#1552).
- Site: guild pages count members by last login (7 days, 30 days, longer, not known), each count filtering the roster, and phone roster rows show the rank (#1553).
- Site: achievement pages show the icon, the category path, a faction limit and the rewards, and the list opens with a by-category overview with counts and points (#1556).
- Site: an armory character's Talents tab draws the class's trees with the character's ranks and opens the build in the talent calculator (#1541).
- Site: database pages lose the empty block above the tabs: facts sit beside the box, facts nobody has reported fold into one "Not yet reported" row, and quest and boss pages drop the box that only repeated the title (#1542).
- Site: the home page opens on live data under the hero: the newest facts to reach three installs (with item icons and quality colours), the top of the guild ladder and this week's census class shares with the top movers. Each panel says so on its own when its read fails. Start here is one row of five, and the trust figures' labels are sans.
- Site: an armory guild page opens on its summary (roster, members read, level 60s, average item level) and a one-row class bar, lists the top five by item level, folds instances with no kills behind one line, and names rank 0 Guild Master.
- Site: a character page opens on the verdict: a facts strip (item level, Gear Score, honorable kills, achievements, quests, read age), rank badges with their region and ruleset, spec cards and profession bars above the gear; an empty dungeons-and-raids section is one line.
- Site: NPC pages read like a database entry: level, rank badge, type, reaction and zone link under the name; tabs in order Drops, Sells, Starts, Ends, Boss, Map with empty ones left out; drop and goods items in their quality colour, and the drops table sorts by item, count or rate. The NPC list shows ranks as badges and links zones.
- Site: quest pages show the side in its faction colour, the type (group, dungeon, raid) and category in the header, Start and End NPCs, rewards with icons in their quality colour, and the quest chain as a row of steps with this quest marked.
- Site: Players shows each character's last login and links its guild's own page, and boss pages take comments and screenshots behind the same switches, once the owner applies `20261126100000_directory_login_boss_pages.sql`; until then Players reads as before.
- Site: item tooltips show "This Item Begins a Quest", link Use and Equip lines to the spell page on the item page, and sum up players' reported numbers in one line with each number's installs, build and date behind it.
- Site: Players is a directory to browse characters: class, race, faction, level, region, ruleset and guild filters in the address, sortable headers, 25/50/100 rows, names in class colour, guild links to that guild's members, and before a search the latest reads and the best item level of each class.
- Site: the database lists work as one system: each row starts with the entity's icon and its name in its colour (item quality, a faction's side, a quest's side, a set's classes), columns run name, numbers, where, status, id, a Rows choice of 25, 50 or 100 sits beside the pager (?per=), more columns sort in the URL, the spell list filters by class, game-file lists lead with the unconfirmed mark, and the dungeon list folds into one line per row on a phone.
- Site: item tooltips read like the game's: reported armour, stats, resistances and DPS in white, and a set piece lists its set's pieces and bonuses under the set's name (linked on the item page). The hover card and the item page's box now come from one builder.
- Site: boss pages, one per dungeon and raid encounter at /database/bosses: the instance and order from the game files, the creature players tie to it, its loot, kills and linked characters' kill counts, linked from instance and NPC pages, search, the sitemap and hover cards.
- Site: NPC, object, quest, vendor and zone pages draw their agreed positions on the zone's map above the tabs, one zone at a time with a switcher, a legend and a link to the world map.
- Site: spell and zone pages list what each game build changed about them (numbers, talent ranks and positions, map bounds), newest first, with a link to the build on /changes.
- Site: every database entity page fills one shared template, so headers, quick facts, side column, tabs and the Open data and Report wrong data row sit in the same order on all of them.
- Site: hover cards on links to achievement, faction, title, quest chain, zone, dungeon and raid, item set, mount, companion pet, currency, holiday and hunter pet family pages, and search finds spells, vendors and item sets (the type-ahead too, for spells and vendors).
- Site: entity pages share one layout: spell, instance, zone and Alliance/Horde faction pages show their game art in the header, instance sections are tabs, achievement, faction, title and quest chain pages get the wide-screen side column, and empty tabs read from one wording table.
- Site: every database page has its own link preview card (the name, its type and a few of the page's facts), and a Report wrong data link that opens the Wrong data issue form with the page, its type, id and game build filled in.
- Site: item and NPC pages show the model picture from the game files beside the quick facts, where the page already names the item or NPC.
- Site: zone pages gain a Places tab with the subzones and the points of interest the game files name, each point linked to its spot on the map, and the achievement list groups by the categories the game files name; labelled found in game files, unconfirmed.
- Site: the database lists holidays and world events (when each starts and how long it lasts) and hunter pet families (icon and the spells on each family's skill line) from the game files, each with its own page, in search and the sitemap; labelled found in game files, unconfirmed.
- Site: instance pages show how many linked characters killed each boss and cleared the instance, and /armory/clears/<instance> lists recent clears (migration `20261125120000_instance_clears.sql` applied 2026-11-25).
- Site: model pictures, kb side: `npm run kb -- client-renders` draws a still picture of each creature display and item model the site's gates list (NPCs on the NPC list, items 3 installs reported) from unencrypted game files, names each by a hash of its inputs so a new build reuses unchanged ones, and writes `renders.json`; `upload-game-assets.mjs --renders` uploads only the pictures the bucket lacks. Pages show them in a later change.
- Site: players can upload screenshots for item, quest, NPC, spell, zone and instance pages; a moderator approves each before it shows (off until `EVERLOOT_SCREENSHOTS=1`).
- Site: the header has six items instead of nine: Community (players, guilds, rankings, census, addons), Database, Tools (market tools and planners), Guides, Chat and Profile, with Menu only below 1280 px; labels, badges and table headers are sans, the header's pills share one small button size, and docs/design/direction.md sets the site's type, colour and component rules.
- Site: comments at the bottom of item, quest, NPC, spell, zone and instance pages, for signed-in players with a handle: a little markup, spoiler tags, links only to everloot.app and well-known WoW sites, a 15-minute edit window, delete, report, and a moderation page for any number of moderators. Off until `EVERLOOT_COMMENTS=1`; site only, not in the open data, API or MCP.
- Site: armory character pages are a character sheet: a header with portrait, class-coloured name, faction, region and guild; the gear around a summary of item level, Gear Score, ranks and key stats, in quality borders with item levels, collapsing to one list on a phone; the dungeon progress line in its own slot. A character the addon saw that the armory certainly has (same first name, realm in its region, guilds agreeing, one of each) now has one page: `/characters/forever/<realm>/<name>` redirects there permanently, the armory page shows what the addon last saw, and the site search links it.
- Site: a character's armory page shows its dungeons and raids: each instance with a synced kill, every boss killed or not, kill counts and first and last kill days. Instance pages count linked characters' clears and boss kills, and `/armory/clears/<instance>` lists who cleared it (after `20261125120000_instance_clears.sql` and `EVERLOOT_INSTANCE_CLEARS`).
- Site: a guild page is the guild's home: its crest (or a faction emblem), faction, region and ruleset, members and founding day on top, then a roster you can sort by any column, filter by class and level and page through, with names in class colours, item level and last login; progression, what the addon saw of the guild and the charts follow. A /guilds address for a guild the armory has now redirects there for good, and search and character pages link to it (#1272).
- Site: item set pages at /database/item-sets, from the game files: each set's pieces with their icons, its bonuses with the pieces each needs and the bonus spells, the class its pieces are for and the profession a crafted set needs, marked found in game files, unconfirmed. The item page's Part of set row now links the set
- Site: the database lists mounts, companion pets, toys and currencies from the game files, with a page for each mount, pet and currency (icon, riding skill or cap, the spell that teaches or summons it), in search and the sitemap; labelled found in game files, unconfirmed.
- Site: the signed-in home leads with your main linked character: level, race, class, item level and, only to you, the gold your Desktop App syncs. Your other characters follow as alts, then the Forever blue posts since that character's last login. With no character, one action: Install addon + Connect.
- Site: the header search groups its suggestions into Characters, Guilds, Items and Zones & NPCs, colours characters by class and guilds by faction, finds armory guilds, and Enter opens an exact match (#1271).
- Site: profession pages draw the AH Ledger crafting margins on the server, with each recipe's icon and skill, sorting on every money column, skill, sales-per-day and priced-only filters, 25 to 200 rows a page, all kept in the link, and the time AH Ledger last scanned the prices.
- Site: dungeon progress is on: the Desktop App can download shared dungeon clears for player tooltips, and boss-kill sync records the addon's full character name (migration `20261123110000_dungeon_progress.sql` applied 2026-11-23).
- Site: rankings show US and EU side by side, each ranked on its own, so the region with more characters read no longer hides the other. The Rankings page shows one character board at a time with a tab for each, and names carry their class colour.
- Site: farming routes and the Tailoring, Leatherworking and Skinning gather lists place a mob in a zone once 3 installs looted its kills on that zone's map; until then the mob's agreed map pin decides, as before.
- Site: a zone's page links to Farming routes and the cloth and leather lists by the same rule: a mob counts in the zone where 3 installs looted its kills, otherwise where its agreed pin is.
- Site: a linked character's page can show its lifetime gold from the addon, under its own Gold sync and "Show gold" switches, both off by default; your lifetime totals add total gold acquired and most gold ever owned. Gold is never ranked.
- Site: armory character pages gain a Play history tab from Blizzard's lifetime statistics (quests, kills, deaths, fish, flight paths, dungeons, boss kills and more), with six new rankings and each character's place on them. Owners can show it on a linked character's page with a new switch, and see their linked characters' lifetime totals in one table.
- Site: Guild Masters can claim their guild through a linked armory character, appoint member editors, and publish a bio, raid days, links and recruiting needs. Claims are checked against the stored roster on every edit; in-game crests appear when Blizzard provides their images.
- Site: guild progression counts each boss once enough roster members hold the kill, with group-size thresholds, clear bonuses and a private score ranking beside the raid ladder.
- Site: character sheets gain a Progress tab with every instance and boss in the client files, observed availability and private, consented owner kill history; a shared progression model and roster loader prepare guild member progress.
- Site: character boards filter by class and faction; /rankings shows the best Gear Score in each class, character and guild name searches, and links to add your character or guild.

- Site: Guild pages show population tiles, class mix, level and item level bars, and a sortable roster.
- Site: Add a missing guild or ask for an older guild to be read again from the armory's add-a-guild form.
- Site: /players lists Blizzard profiles before a name is typed, with class, race, faction, region, ruleset, level and guild filters, gear sorting and 25 profiles per page; name searches still show addon sightings and hide links.
- Site: each realm's Auction House page links a Market changes view (`/tools/auctions/<realm>/changes`): for one house, the week's risers and fallers by market value on solid days (up to 25 each, with from and to values, the days compared, units listed and reporters), then the items with no comparison and why (new, thin, trimmed, stale, no baseline); it reads the stored boards only and says so when they are unavailable.
- Site: /rankings leads with the leaderboards: characters by item level, Gear Score and honorable kills, guilds by average item level and by raid progress in the newest raid, each a top 10 with a link to its full list and an All, US or EU tab in the URL; the census rankings follow under Who plays. The hub stays out of search engines while it shows Blizzard's boards, as every armory page does.
- Site: the scheduled jobs can run in a Worker of their own (`everloot-cron`, same build, no routes), so the snapshot job no longer shares memory with page and MCP traffic; off until the maintainer deploys it and sets `EVERLOOT_CRON_WORKER` on the site (docs/OPERATIONS.md, "The cron Worker").
- Site: the private operations summary job stays on the site Worker when the cron Worker takes the other jobs, since only the site holds its pseudonym key; the cron Worker no longer needs the character or operations secrets.
- Site: armory character pages show the header with when the character was last read, and put gear, talents, stats, PvP, achievements, professions, reputations and quests in tabs; a tab with nothing stored says why in one sentence.
- Site: chat answers read at 16 px with tables and code drawn, the first sentence as a summary line and the links next to each claim as source chips; a still skeleton shows until the first words arrive, a failed answer offers Retry, and an item card that cannot load says so after 10 seconds and links the item page.
- Site: `/api/market/prices` takes `fields=full`, which appends to every row when the scans behind the price were taken (`updatedAt`), the price's age in days and its one-day change; without it the seven-field rows are answered as before, so installed Desktop Apps keep reading them. `market_value` and the item auction pages say what each value rests on: how many public days in the last 60, with the thin and trimmed ones counted, how many solid days in the last 14, and when only Everloot's own scans made them public. Protocol 2.5.0 (record protocol unchanged).
- Site: search and the search box suggestions find a name with its words in any order ("cloth linen") and past a small typo ("lnen clth"); when a typo was read, the search page says which words it searched for.
- Site: the header and database search find NPCs by the Warcraft Wiki name their pages print and suggest zones as you type; each suggestion says what it is, the list ends with "All results", and search answers every casing of a query from one cached page.
- Site: Herbalism has a gathering guide at /tools/professions/herbalism/gathering: herb zones with the herbs looted in each, every herb's zones and the Herbalism trainers players saw, all at 3 installs.
- Site: the world map has a Flights for switch (Alliance, Horde or both, from the game files' flight map flags), a zone in focus links to its zone page and, where players placed herb spots, the Herbalism gathering guide, and a spot's card copies a link in the zone's own coordinates.
- Site: profession pages list the game-file recipes 50 at a time (25 to 200), with search and skill range filters in the URL, instead of sending every recipe; AH Ledger crafting margins also sort by net value and sales per day, and the sort is kept in the URL.
- Site: the armory crawl spiders every guild its stored characters name, refreshes active and top-ranked characters daily (others every 20 days), raises its hourly budget to 12,000 calls per region, and fails the job after 6 runs in a row with no Blizzard call.
- Site: `/tools/disenchanting` shows what disenchanting gives on WoW: Forever by the game files' own bands (armor or weapon, quality, item level range), from the disenchants players recorded once 3 installs disenchanted in a band: each material's chance and units, the value per disenchant on your realm's auction house before and after the cut, the materials' prices, and the listed items worth more as materials than their buyout. Item pages gain a Disenchant tab, and `GET /api/rollups/disenchant` serves the bands.
- Site: AH Ledger crafting margins can be sorted and filtered, with shareable market URLs.
- Site: /search can find a character nobody has stored yet: a full "First Surname" with no match is looked up in Blizzard's character API (US, then EU) and the character is stored and listed. Off until `EVERLOOT_ARMORY_LOOKUP=1`; limited per address and site-wide, never for crawlers or the header's type-ahead.
- Site: armory character pages show completed achievements, faction standings and the number of completed quests from Blizzard's character API, each with the time of its read; the crawler keeps only those fields and deletes each part 30 days after its last read.
- Site: the armory has a guild directory at /armory/guilds: search by name, filter by region and ruleset, sort by members read, average item level or level 60 count. Guild pages show the class mix, levels and average item level, a guild hidden through /guilds/hide leaves the armory too, and ranking rows show the region as a coloured chip. Counts start once the new database migration is applied.
- Site: zone and dungeon pages show their terrain types (Desert, Snowy, Swamp, Haunted, Strongholds and Cities and the rest) and the gear whose effect works there, and `/database/terrain` lists every terrain type's zones and instances and every item, enchant and set bonus that changes run, mount or swim speed, all read from the game files.
- Site: Add daily auction reports with archived asking-price movers, house spreads, RSS and downloadable share cards.
- Site: browse Blizzard auction house data by region and house, search item names, sort and page through current prices, and read 30 days of daily unit prices per house on the ad-free item pages.
- Site: add AH Ledger 30-day item price history, profession crafting margins, auction deals and per-market listed-value comparisons, read in the browser with source credit and upstream cache lifetimes.
- Site: explain addon directory rankings, approved listings and how to report wrong data in two linked guides.
- Site: document Worker builds, release checks, MCP version files and dated desktop signing status in the package READMEs.
- Site: the market prices API accepts up to 100 item IDs to fetch public prices beyond the most-listed 2,000 items.
- Site: drop API and open data rows include descriptive 95% Wilson ranges and sample precision, not guaranteed drop chances.
- Site: auction item pages show AH Ledger's latest price for the item on each Forever market, both factions, US and EU on the all-realms page and the realm's own ruleset on a realm's page, read live from AH Ledger's API with its credit link and never stored.
- Site: auction item pages show the one-day and seven-day price changes when solid public days support them.
- Site: prepare opt-in private boss-kill sync for linked characters; awaiting migration and policy approval.
- Site: add Start here shortcuts with a remembered class on home and WoW: Forever, plus a three-question ruleset chooser that explains its suggestion.
- Site: the gold ledger page shows where your gold went for the last 7, 30 or 90 days: spent, earned, net and spent per day against the period before, each spending category's share and change, a daily spending chart by category, the largest single payments, auction sales by item with the house cut and sales still waiting in the mailbox, and resale: each item you both bought and sold with its average paid, average received after the cut and profit. Gold history is a line over real time, and the week card stacks on phones.
- Site: the gold ledger page now reads the addon's own local ledger and roster from the dropped Everloot.lua, in the browser: repairs, vendor purchases, trades and mail show beside the uploaded categories, gold moved between your own characters stays out of the combined totals, and daily closing gold joins the history. Nothing is uploaded.
- Site: filter auction browsing by region, including unknown-region records, with matching counts and compact realm names that preserve the full recorded label on hover.
- Site: private operations dashboard with owner-excluded contribution activity, source health, cost estimates and compact realm badges; optional per-upload character attribution stays under the contributor's control.
- Site: item pages link to a page of Blizzard API auction house prices, headed "Blizzard auction house data, as of" the time Blizzard published them, credited to Blizzard Entertainment and kept apart from player-reported prices; that page loads no ads or analytics and no shared cache keeps it. An hourly job (off until the maintainer turns it on) stores per-item summaries, and a purge that runs either way deletes anything older than 30 days.
- Site: a visible bug button on every page opens the existing GitHub report form, with Discord and email alternatives and private page URLs omitted.
- Site: item pages' social cards show the item's game icon (text-only when the art is off or unreadable), and on wide screens entity pages move their summary, facts and map into a right column.
- Site: show labelled, linked Warcraft Wiki NPC names when one or two installs unanimously report a matching name.
- Docs: docs/ADDON_FEATURES.md lists every released addon tool, the CurseForge description covers each of them with a command list and two labelled website views, and a CI check fails when a `/everloot` command or settings switch is missing from either.
- Docs: describe NPC name agreement, the private version 2 catalog and the inert spell wiki path.
- Site: show labelled Warcraft Wiki names for NPCs and unnamed spells, and anonymous unconfirmed item stat values from one or two players.
- Docs: document wiki name fallbacks and labelled partial stat reports.
- Site: keep local boss-kill history out of public upload batches.
- Docs: explain how to regenerate Collection instance data and its agreement snapshot.
- Docs: tagged addon releases also upload to Wago Addons once its token and project id are set, and attach a byte-identical `Everloot-<version>-forever.zip` for WowUp; RELEASING.md adds the manual WowInterface step, and the CurseForge description leads with tooltip prices, the Armory and the profession planner, says how to check Everloot's claims and drops the removed Disenchanting tab.
- Site: search engines and AI assistants now find more of the site: spell pages that create, cost or teach
  something or sit in a talent tree, each zone's coverage page once players have confirmed something there, the
  class chooser once it is reviewed, and the lore pages about an NPC, item or quest players have named in WoW:
  Forever are in the sitemaps, and llms.txt names every database list, from spells to quest chains. A talent
  spell's page now shows its class, tree, row and ranks.
- Site: a dungeon or raid page gains a Loot section after Bosses: for each boss 3 installs report, the loot table of
  its creature, the same rows its NPC page shows, or how many installs have looted it so far. In the list, an instance
  the game files place no entrance for says so beside its id, with the reason on hover.
- Site: every database page now tells search engines its name, id and address, so results link the right page.
- Site: lightweight armory profiles with equipment slots, supported character details, manual Blizzard-link submission, queued refreshes and consent-controlled links to shared addon data.
- Site: the armory opens at `/armory`: a page for every WoW Forever character and guild that Blizzard's API returns,
  read hourly, with guild rosters, three boards (item level, gear score, honorable kills), a form to hide a character
  and a form to ask for one. Each page says "Data from Blizzard Entertainment", carries no ad and is not indexed yet.
- Knowledge base: the open data export's game-files folder gains one file per committed catalog (achievements, factions,
  titles, quest lines, mounts, encounters, recipes, class gear and its restrictions, class spells, races, legacy perks,
  talent nodes, raid buffs): ids, the names the files hold and each file's build, every row counted, with a schema each
  and a manifest line. The README and the download page no longer list the catalogs as missing. Nothing observed changes.
- Site: every record kind has a docs page, `/docs/api/records/<kind>`, generated from its schema: each field with its type,
  whether it is required and its description, nested fields included, whether the kind is in the public corpus, where it
  goes, and the cross-field rules the server checks. The sidebar lists them and the schemas table links each kind to its page.
- Site: the API docs list the site-internal routes, `/api/suggest` and `/api/map/pins`, with a note that they serve the site's pages, may change without notice and are not part of the protocol.
- Site: the account guide and the addon page link the sample character page (/showcase/character), so a player can see
  what a character page holds before linking one. The sample stays out of search and the sitemap.
- Site: a profession page answers to its skill line id, `/tools/professions/171` or `/tools/professions/171-alchemy`, and
  redirects for good to the slug page it already had, keeping the skill range and class context in the query; an unknown id
  is a 404 and no existing URL changes. The MCP profession_path and recipe_thresholds links carry the id in that form.
- Site: NPC pages show agreed goods and quests with their reports, link to the vendor, and show level, type and reaction even before players agree on a name.
- Site: vendor, achievement, quest chain, zone and instance pages carry In short and Copy for AI like the other database
  pages, each line saying how many installs agree and when, or that nobody has reported it yet; a vendor links its NPC's
  card as Raw JSON. An achievement page also links the Collections tool and says under its criteria what Confirmed means
  and whether this one is.
- Site: a "Write a wiki page" guide under Docs › Guides says how a wiki page is proposed and reviewed, with the page
  types, the front matter, the rules and the check from the wiki README; the wiki hub and the lore archive link to it.
- MCP: generic search and exact-name lookup discover agreed gameplay names and zone ids, with separate record and
  game ids and source labels.
- Protocol: 2.1.0 adds optional gameplay identity and provenance fields to MCP knowledge hits.
- Site: a faction page and a title page carry In short, Copy for AI, a "Player reports" fact that stays an empty meter
  until three installs agree, a "Track this" link to the collections tool and a relation tab ("Reputation from" on a
  faction, "Earned by" on a title) whose empty state names the 3-install rule and says what no game file read so far
  carries; a faction page also shows its lore archive page when the archive has one under the same name.
- Site: a class page links the census narrowed to its class and the classes ranking, and the search page with no
  query lists what a search finds (items, NPCs, quests, zones, objects, the lore archive, tools and docs), each
  linked to its list, with four queries to try. Before, the class page stopped at the database links and an empty
  search page showed the field alone.
- Site: `/docs/mcp` tables the record kinds the knowledge tools cover, where each kind comes from and the tool that
  reads it on its own, and says how a record id is formed: a catalog record's stable synthetic id against the in-game
  id the page tools take.
- Site: the limits and keys page has a Scopes section: a table of every scope a key can carry (read:public on every
  key; read:own, link:own and sync:own opt-in on the key form), what each allows and which routes check it. A test
  keeps the table at one row per scope the code defines.
- Site: the MCP resources page gives each prompt its own section (title, arguments with their allowed values, the
  `prompts/get` call and the message the server returns), shows one `resources/read` of the builds resource with the
  shape of its document and one entity read that equals the `item_page` answer, and the MCP sidebar lists the three
  prompts under the page.
- Site: an item, NPC or quest page shared on Discord or X shows its own card: the name, its type and how many of
  the 3 installs agree on the name, as text on the brand canvas. Before, every database page showed the site card.
- Site: the gear rankings are scored every 30 minutes by a new cron (`/api/cron/profiles`) and stored, instead of on
  every page view; the boards say how long ago. Each view still filters the stored boards against who is ranked right
  now, so a switch turned off takes a character off on the next request. Ranked characters get a daily history of
  level, item level and Gear Score, drawn as a chart on their page from the second day. Behind `EVERLOOT_LEADERBOARDS`
  (off; needs migration `20261107150000_profile_pipeline.sql`). Design: `docs/design/2026-11-07-profile-pipeline.md`.
- Site: item level and Gear Score rankings for linked characters at /rankings/item-level and /rankings/gear-score
  (`EVERLOOT_LEADERBOARDS`, migration `20261107120000_gear_board.sql`, the data policy's "Gear rankings"). A character
  is on them only while its player made the page public, turned gear sync on and chose "Rank my gear" on the account page.
  Both numbers are averages over 17 slots with each item at the game files' item level; Gear Score v1 weighs each slot by
  its stat budget in the game's `RandPropPoints` table. Filters by ruleset and region, and the character page shows its
  place on each board.
- Addon, Desktop App and site: a linked character's active talent build syncs to its page. The addon keeps it as a
  keyed `talent_owned` row (local only, deleted by `/everloot completion off`), the Desktop App sends it with the other
  synced categories, and the site keeps it under the talents switch. The anonymous `talent_snapshot` is never synced.
- Site and MCP: while few players upload, Everloot's own installs (Worker secret `EVERLOOT_TRUSTED_INSTALLS`) make an
  Auction House day or a census count public on their own. Everyone else still needs 3 reporters, and a census count
  still needs 10 characters, the hiding of small counts and rounding to 5. A value that rests on them says "includes
  Everloot's own scans" on the Auction House pages, in chat price answers and `market_value`, and the census and
  `population` say when their numbers include them. Scans already waiting for a third reporter count from the next
  rollup run.
- Site, behind `EVERLOOT_PRIVATE_SYNC` (off; its migration is not applied): private sync of your own linked characters.
  A key with the new `sync:own` scope sends a character's gear, active talents, professions, reputations, raid lockouts,
  and achievements and titles. Each category is kept only when you hold that character's live link and turned its sync
  on, and only its newest capture is kept. You see it all on a signed-in preview, and each section shows on the
  character's public page only when you switch it on. Turning a category's sync off or unlinking deletes what was synced.
- Site, behind `EVERLOOT_PRIVATE_SYNC` (off): /account turns each linked character's sync and page sections on and off,
  and links to the preview. A sync key may send 20 times an hour, and achievements count only those the character earned.
- Addon and Desktop App: with the completion tracker on, the addon keeps each of your characters' professions (rank of
  max rank) and this week's raid lockouts (bosses killed of total, reset time) under the completion key, latest state
  only, and the Desktop App's Characters page shows them on the keyed rows. They stay on your computer: no upload, the
  upload page included, sends them, and the Desktop App's Chat does not read them. Not yet checked in game.
- Site: the Auction House lists each realm that has scans but no public prices yet, with how many of the 3 players needed
  have scanned there ("1 of 3 players have scanned; prices go public at 3"). A player is counted once per upload address,
  on the item with the most players on one day in the last 7. `/api/market/prices` without a realm returns the same counts
  in `pending`. Counts only: no price or quantity below 3 players is shown.
- Desktop App and site, behind `EVERLOOT_CHARACTER_LINKS` (off): the addon's `/everloot link <code>` (0.3.15) writes one
  link row for the character you are playing, with a code made on the account page. The Desktop App, signed in, sends it only
  to the account's own link endpoint; uploads never carry link rows. The account page lists your linked characters,
  linked or frozen, and unlinks them. A link is a claim from the addon file, not proof of ownership.
- Site and MCP: racial traits from the game files (build-stamped `races.json`, found in game files, unconfirmed).
  Each class page lists, under "Who can be a {Class}", every race's traits with active or passive and the short
  text; `/wow-forever` adds a trait table per faction. New MCP tool `class_races` (protocol 1.20.0): the races that
  can be a class per faction, with trait names and no game text; the chat uses it for builds questions.
- Site: **Copy for addon** on both planners, exporting the selected talent set or planned raid code.
- Site: a news section. Posts are Markdown files under `kb/news/` with front matter (`npm run kb -- news-check`
  runs in CI), written in the wiki's syntax so they link database entities and wiki pages the same way. Published
  posts appear at `/news` and `/news/<slug>` with Article structured data, in the `/news/feed.xml` RSS feed, in the
  sitemap and in llms.txt; a draft is built nowhere. Blizzard's own posts stay on `/changes`, which the hub links.
- Site, behind `EVERLOOT_GUILDS` (off): `/guilds`, a ladder per raid from the kills two members' installs agree on
  (bosses killed, then first to the latest kill; no score), with guild search and realm and faction filters;
  `/guilds/<realm>/<guild>` with progression per instance, the officers' roster and the characters seen in the guild
  (labelled as sightings), activity and a hide form that works without an account. MCP `guild_search` and
  `guild_rankings`, and `guild_board` gains the ladder side; the open data export gains `guild-kills.ndjson` and
  `guilds.ndjson`. Migration `20261025120000_guilds.sql`, applied by hand before the switch goes on.
- Site: `/tools/collections` opens on a completionist overview, a "Total complete" bar and one bar per category
  from the agreed lists, with done, missing and started views and a "remember this character" helper on the browser.
- Site: `/tools/gold-ledger` reads `Everloot.lua` in the browser, nothing sent: characters, the last 30 days of money
  in and out, this week, categories, receipts and gold history. The published ledgers stay below.
- Site: the header search box suggests dungeons and raids as you type, from the same rows as full search, with or without
  the leading "The": "deadm" offers the Deadmines, labelled "Dungeon, level 16". A box scoped to items, NPCs, quests or
  objects keeps to that type.
- Addon and site: the census also counts players the game shows a nameplate for (`via: "nameplate"`, protocol 1.26.0),
  at most 10 new ones a second; still race, class, level and faction only, and the players module still never reads
  nameplates. Needs the next addon release; no migration.
- Site: `/api/health` has a route test: a fresh heartbeat answers 200, any other 503, both `Cache-Control: no-store`,
  and the snapshot is read again only after a minute. The route itself is unchanged.
- Site: the open data export, at `/database/download`. The published data as NDJSON files anyone can download
  and build on, under CC BY-SA 4.0: what three installs agree on, and the game files' own layer, with a
  manifest that says the build, the date the data was current, the method, the row count of every file and
  what each one counts. The local Classic baseline is never in it — it is GPL-derived and stays on the
  maintainer's machine — and a fact fewer than three installs agree on is not in it either. The page says so
  in the same words as the policy.
- Site: `/database/coverage` says how much of the game three players have agreed on, per zone, per type and
  per field, with the confirmed share beside the settled one, and the zones that need players first. A type is
  at its plateau when 90% of its expected facts are confirmed, 75% are settled, and under 0.5% became confirmed
  in the 28 days before the data date; about 2% of the settled facts are left out each week, picked by a hash
  of the fact and the week, so every settled fact is looked at again about once a year and the load stays
  flat. A fact a patch may have changed counts as neither confirmed nor settled.
- Knowledge base: `npm run kb -- coverage-report`, a local report of the facts that are missing, reported,
  contested or spread, by zone and level, with the expected counts written beside it. Local only: the counts
  are uploaded, never the rows.
- Knowledge base: the settled list, one list per client build of the facts three players confirmed and two
  more agreed on, and the uploaders that stop sending what is already settled. The site's copy is served at
  `/api/coverage/settled`. The server-side tally of the extra agreement is behind a switch that stays off
  until the data policy says how it is published.
- Site and MCP server: a `coverage` tool, the same counts as the coverage page as text, per zone and per
  type. The public tool list is 29 tools; the directory submissions carry the older count until they are
  updated.
- Site: a page per dungeon and raid, with the entrance players confirmed, the bosses and their kill counts,
  and the treasure markers on the map, all read from the same readers the zone and object pages use, so a
  marker on the map and a row on a page cannot disagree. The pages are in the sitemap and `/database` links
  the index.
- Knowledge base: `npm run kb -- name-gaps` opens with the counts: how many items, quests, item sets and
  spells carry a name today, and which source each name came from — the game files, the Warcraft Wiki, the
  local baseline, or the players. A source that was not read says so instead of printing a zero.
- Knowledge base: `npm run kb -- name-gaps`, a local report of the items, quests, item sets and spells that
  still print as an id, each with the reason and what would fill it (a rule decision, the addon's uploads, or no
  source yet). Ids only, never names.
- Site: the data layer for linking a character to an account, off by default. A signed-in player gets a code
  (live 15 minutes, good once), and a `character_link` row with that code is sent to `/api/me/characters/links`
  from the site or with an API key that has the new `link:own` scope. The GUID is replaced by a keyed hash, the
  census must agree on race, class and faction, hidden characters are refused, and a character claimed by a second
  account is frozen on both. Nothing is public and there is no page for it yet. Off until the migration is applied
  and `EVERLOOT_CHARACTER_LINKS=1` is set; intake never stores link rows.
- Site: rankings at `/rankings`. Classes, races and faction balance by ISO week, from the census under its
  usual rule, with a weekly chart and each rank's change against the week before. They start with the first
  full week after launch.
- Site: an achievement's page lists its criteria, with how many each needs, once three players sent the same complete list; the list is agreed apart from the entry itself. Lists and search still show no criteria wording. Run the completion rebuild (`?rebuild=1`) once to fill it from uploads already stored.
- Knowledge base: an NPC seen at its window places a pin like a spawn position (three installs on one map);
  a targeting position still never does. Object spawn points are clustered per object and zone, become a pin
  at three installs with a key that stays put once published, and an object's name needs three installs to
  agree. Fishing (the bobber, or an object installs agree is fished) is never a pin. An upload of an event
  that only adds fields to an earlier copy, as when an older Desktop App had dropped them, replaces that copy
  instead of withdrawing the event as a conflict. The map shows none of this yet.
- Docs: a page for addon authors at `/docs/addon-authors`: the licences and the credit line, the records API, a free key and
  the files as three ways to get the data, a skinning loot recipe in curl, JavaScript and Python, why the site's drop
  rates leave skinning out, and how to build an offline pack.
- Site: download shortcuts (`/download`, `/downloads`, `/desktop`, `/curseforge`), CurseForge install choices and a
  Desktop App button for your operating system make downloads easier to find, including on phones.
- Site: Zone pages have an Items tab with the items players looted from the NPCs and objects confirmed there, each with its source, observed frequency and installs (an item two sources drop is one row with its sources under it, 50 items a page), and an empty zone says a rate needs loot windows from 3 installs. The header links the zone's coverage page and its wiki page when one is published, and a line under the tabs links the farming and gathering pages that list the zone. When the loot tables cannot be read the tab says so instead of vanishing.
- Site: dungeon and raid pages list the quests players filed under the instance in their quest log (matched by the quest-log header 3 installs agree on), with installs and last seen, and every boss under Loot says when no creature is tied to it yet. Instance 2999 shows as Ruins of Lordaeron, a name taken from the game files and marked as such.
- Site: Quest pages link their chain, previous and next quests, and reported zone; chain lists explain quests whose names are not reported yet.
- Site: object, instance, faction, title, achievement and vendor pages now link the Warcraft Wiki lore page of the same name, item pages do too when the name shown is the wiki's, and lore pages link back to the database page (zone, instance, object, faction, title, achievement, NPC, item or quest). A link needs an exact name that only one page has on each side; a name two pages share gets no link. Zone pages follow the same rule, and a Warcraft Wiki copy is indexed and listed in the lore sitemap exactly when it links back.
- Site: spell and vendor links show hover cards, with the spell text and build or the vendor's agreed goods count.
- Site: the home page now states the site's promise, "Every fact shows how many players saw it, and when", with three counts under it: the installs that have reported, the facts they have confirmed and the facts waiting on one or two more installs, each with the data date and build, or "unrecorded" when the stored coverage score cannot be read. An empty loot tab on an NPC, item or object page now ends on how many installs it takes, beside the Get the addon link, and the MCP server's instructions state the same promise.
- Site: /database/recent and its RSS feed list the entities whose facts reached three installs in the last 30 days;
  dates from before the feed existed are marked estimated.
- Site: /tools/bags shows the cheapest bag of each size on one realm's auction house and what each added slot costs over your smallest bag, and item tooltips print a bag's "14 Slot Bag" line; slot counts come from the game files, prices from players' scans.
- Site: the world map shows zone or continent coordinates on hover and shares pins in the address; Shift-click or use Pin map centre, and Clear pin removes it.
- Knowledge base: count stack units and average coin per loot window internally, keeping public answers and exports unchanged.
- Web profession pages plan an individual recipe, and Desktop Market explains how to verify its price file in WoW.
- Site: auction and recipe links keep the chosen market. Compare Blackwater prices, value a bag or bank, filter dungeons by level, and save or share a Legacy plan.
- Site: a news post can be merged ahead of its date. It stays hidden like a draft until 16:30 UTC on its `published` day (9:30 AM in Arizona), then appears on /news, the feed and the sitemap with no deploy.
- Site: Rankings opens on every character board as a card with its top three, and each board pages its top 100 with rank badges, shared ranks for ties, and class-coloured names.
- Site: dungeon and raid bosses show their loot. Once 3 installs loot a boss's creature within two minutes of their kill, the boss and instance pages show that creature's loot, and the creature's NPC page links back to the boss.
- Site: the addon directory opens with boards for active, rising and most installed projects, with comparison bars and links to every project's tracker entry.
- Site: /methodology explains how auction prices are made: what a scan reads, reporters and public days, market value, minimum and historical, the open-scan limit, what one player can't move, the two market labels, the house cut, and which houses have no prices yet. The auction pages' "How are market values made?" fold links to it.
- Site: the auction hub's tool row and each item page's price links now lead to the Blackwater price comparison (/blizzard-auctions/cross-house), which shows faction-to-Blackwater spreads after the sale cut; the item page opens it filtered to that item.
- Site: the auction hub and market pages say "Alliance and Neutral houses have no scans yet; every public price comes from a Horde house" while the rollup holds no Alliance or Neutral scan and a Horde house has a public price.
- Site: a boss's loot is tied to its kill by the encounter a loot window names, where the addon sends it, before loot timing; older windows keep the timing tie.
- Site: NPC drops and Farming show loot values for your auction house. Compare open-world mobs and their best drops by observed yield, check available demand estimates, and enter your pace to project an hourly return.

### Changed
- Site: a crafting guide with a chosen realm and house can now use recipes other players sell at the auction house. A recipe joins the route when materials plus the recipe cost less than the route without it. The step shows the recipe's price, how many are listed and how old the price is, with a button to plan without it. Recipes with no recent listing that could still help are named under "Could be cheaper if you find this recipe".
- Site: a profession guide opened without a realm asks for one at the top, and shares the realm and auction house you pick with the Auction House and Disenchanting pages. A link with `faction=` picks the auction house the way `house=` does. Opening a link to a realm no longer replaces the one you picked.
- Site: Compare builds, Guild board and Inventory value open on a labelled example instead of an empty box. You can use a build you saved, pick a guild from a list, and add items by name.
- Site: three unfinished pages are offline. The class chooser stays closed until its questions and facts are reviewed, the made-up sample character is gone, and the page about the Olympus guilds now opens the guild search with the name filled in. The guild board links that search too.
- Site: database pages put the answer first. Vendor prices come before the map, long achievement lists use up to three columns, pet abilities and class spells link their ranks, and set pieces show their quality color. Loot tables show the drop chance on phones, and a chest or object shows percentages only after players have looted it 50 times.
- Site: New public facts, Coverage and Loot observations are easier to read. New facts are grouped by day with an icon and what each one is. Coverage opens on the zones closest to being confirmed and shows how many facts are confirmed. Loot has one row per creature or object with its most seen items, and a search box.
- Site: while a player has paused combat history for a character, ChatGPT and Claude connections see that it is paused instead of the saved entries, and the character sheet leaves out the last combat date until it is resumed.
- Site: database pages we know little about are now short. They show what the game files hold, a "What we still need" box with a way to help, and links to more of the same kind. IDs, the game version and "Copy for AI" sit under "Data details". Merchant's Favor now links to the delivery cost page.
- Site: pages say plainly what is missing, and leave out what is empty. The raid planner opens on a labelled sample raid and shows its coverage as short scores. The home page, the addon boards and the instance list drop cards and columns with nothing in them. The delivery page says what each Unknown needs. A dungeon's lore says so when its text was written for another level. The email sign-up is gone from the profession pages.
- Site: private character inventory, the owner character tools and ChatGPT and Claude sign-in are switched on. Owners choose which linked characters share bag and bank counts, "Read my linked characters" keys can be made, and an assistant reads stock only for the character the owner approves.
- Site: the collections page shows every list as an icon tile with its count, and starts with how to connect the addon instead of an install ID box.
- Site: Glint checks Everloot evidence before requesting an AI answer and can use the public map, entity relationships and recipe thresholds when it needs a more specific source.
- Website: the smaller database lists (achievements, bosses, currencies, factions, holidays, item sets, mounts, objects, pet families, pets, quest chains, spells, titles, toys and vendors) now share one layout: the same trail back to the database, linked names with their icon, sorted by name, no column that says the same thing on every row, and one line above the list when nothing on it is confirmed yet.
- Site: Glint shows lookup progress in plain language and groups the sources beneath each answer. Stop releases the composer immediately. If a model fails, retry or use Everloot search for that turn.
- Site: Free AI can look up labelled Everloot evidence. If a model finishes with an empty answer after finding evidence, Glint shows what the lookup found.
- Site: the daily auction report lists each item with its icon, old price, new price and change. A realm's market changes page gives one message when nothing moved. On Auction House Activity you can drop your Everloot.lua file and find an item by name.
- Site: the /database pages key the edge cache on the filter values they actually read: a scraper's unique query string, a tracking tag or an unknown filter value now folds onto the page it renders instead of minting an entry and re-rendering it, and a query the page answers 404 for is never cached. An unknown filter value or an invalid class context no longer shows its error note on the /database lists, because those queries now fold onto the clean page.
- Site: Signed-in Home features a World of Warcraft banner, a larger character roster with class and race art, and a raid-prep panel with current updates and saved builds.
- Site: Chat presents Everloot Free as one mode, connects personal AI providers without leaving the conversation, and answers Master Cooking from the professions catalog.
- Site: Onyxia's Lair leads with its Drakefire Amulet requirement and faction quest routes, with the same guide available in Chat and search.
- Site: Chat answers Fury Warrior leveling questions with build-validated talent routes, calculator links and weapon or level follow-ups.
- Site: Chat answers WoW: Forever build, hotfix and upcoming-change questions from Everloot's published build comparisons and Blizzard timeline.
- Site: Chat asks for the realm and auction house before answering what to sell, then shows recent public listings and asking prices from that house.
- Site: Chat answers named dungeon entrance questions with coordinates, a map pin and guided follow-ups for bosses, loot and quests.
- Site: Assistant setup gives players three choices up front. Chat can use Everloot free, switch to a saved model, or link out to connect another AI app.
- Site: the character-board previews on Rankings show Armory portraits, with class icons or initials when a portrait is unavailable.
- Site: Settings groups profile status in its own panel with a live preview, visibility, and clearer expiry controls.
- Site: chat centers the question box, simplifies the composer controls, and keeps Report a bug below the conversation. The site footer and full-screen map use the same bug icon.
- Site: Guides is the shared reading hub for published articles and reviewed class builds. The old wiki index points there and individual article URLs still work.
- Site: dungeon and raid pages show an outdoor entrance map and can display reviewed interior floors. Loot opens by boss and shows item rarity in the name, icon border and label where the source gives it.
- Site: the upload page leads with a file picker, a review of selected records, and a storage receipt. Desktop setup and SavedVariables help sit beside the upload.
- Site: Gold ledger opens with private lifetime gold from linked characters and shows each capture's date and sync status. The browser file reader and published lookup are available below it.
- Site: the Professions hub starts a leveling plan from your current skill. The guide shows your next craft or unlock, one active shopping list, and where available data stops.
- Site: The Legacy perk planner shows each perk's effect text and updates amounts as you plan ranks.
- Site: Changes groups posts by day, gives game builds compact rows, and puts the latest build, weekly hotfix count, and feed links in a sidebar.
- Site: Plan Legacy perks in three connected trees and track the estimated point budget as you add ranks.
- Site: the lore archive opens with search beside loading-screen art, five category tiles, and three stories. Starter pages have short descriptions, and the zone count links to the full index.
- Site: the header's Tools menu holds the Auction House and the planners (raid, talents, professions, Legacy perks); Bag upgrades and Disenchanting are linked from the Auction House page and the Enchanting reference instead, and the dungeon and raid list moved from Guides to Database.
- Site: the header's Guides menu opens on the guides hub, which lists every written guide; the build-time reviewed-guides switch is gone.

- Site: item detail pages share one CDN copy across the query parameters the page never reads, so a scraper's cache-buster no longer forces a fresh render; the public corpus feed sorts and dedupes `kinds`, canonicalises `offset`/`limit`, and lets equivalent anonymous requests share one 300 s copy.
- Docs: `docs/ops/waf-cookieless-proposal.md` proposes, but does not apply, a Free-plan rate-limit rule and skip rule for cookieless scrapers, keeping verified bots and OAI-SearchBot exempt.
- Site: signed-in visitors, and anyone Cloudflare cleared after a challenge, now read the shared CDN copy of the public database, census, map, changes, search and brief tool pages instead of rendering each page again; auction report pages share the same copy, auction URLs drop query parameters no page reads, repeated market-price requests share one key, and `/api/items` answers repeats from the CDN for five minutes.
- Site: profession plans update as you change skill, remember your Auction House, and put the recipe catalog and market analysis on a separate Reference view.
- Site: blue posts on /changes read like WoW's blue tracker: the poster and the excerpt in Blizzard blue, a Blizzard badge, the poster's role and a chip for where it was posted. Builds stay a compact row.
- Site: the header links Players, Guilds and Rankings directly, ahead of its menus, and Lookup no longer repeats them; the phone menu opens with them as Community. The bar's items show from 1280 px (the Menu button carries them below that) and the build label from 1536 px.
- Site: the header's menus take the keyboard: each trigger says it opens a panel, ArrowDown opens it onto the first link, ArrowUp/ArrowDown walk the links and wrap, Home/End jump to the ends, Tab out closes it, and ArrowLeft/ArrowRight move along the bar; below md the docs' section tabs become one select.
- Site: the rankings boards' faction dots use the faction colours the census introduced, the same blue and red on both pages.

- Site: drop rates, measured zeros and source names show from one player's reports, marked reported, verified or confirmed by how many players agree.
- Site: character and guild progression are public: every synced kill counts, the guild boards on Rankings rank every guild, and a guild's kills count once enough members hold them.
- Site: Glint uses Jovian's illustrated, top-hatted companion in place of the raven, with matching happy and disappointed expressions, transparent edges and gentle motion that respects reduced-motion settings.
- Site: the census race and class tables use WoW class colours, with a stronger shade for higher counts. The sample limits and counting method are easier to find.
- Site: crafting guides show faction emblems and filter auction realms by available prices. Drag either skill handle or enter exact values to update the plan. Shopping lists and recipe details show the original item icons, with matching artwork in the hover cards.
- Site: profession routes surface the next steps sooner on phones, show recipe artwork and learning sources inline, and give gathering tools the same item previews as crafting materials. Consecutive crafts of the same recipe share a row while its skill bands remain in the details.
- Site: NPC pages put reported locations and quick facts up front, open on the most relevant gameplay tab, and show related guides and media where a source links them to the NPC.
- Site: NPC pages bring vendor and quest information higher, put the illustrated map and coordinates in one tab, and make it easier to report a correction.
- Site: NPC pages show available model portraits beside the name and can use approved player screenshots when enabled.
- Site: news tables make counts and percentages easier to compare. The fishing guide puts catch rates and reported zones into tables.
- Site: news posts have larger titles, a shorter byline and a highlighted opening summary when the post provides one.
- Site: news contents sit below the hero on phones. On desktop the reading rail also shows the date, topics and linked Everloot tools.
- Site: item links in news and wiki articles show an icon and item quality color when Everloot has those details.
- Site: the fishing guide links to the Fishing tool after the catch rates and shows how to contribute catches near the end.
- Site: news posts show subheadings at their own level, and news and wiki articles distinguish quotes, tips and notes.
- Site: news sections have more breathing room. Tables, figures and callouts span the article while paragraphs stay at reading width.
- Site: news thumbnails use the article art’s description, and articles end with a clear link back to all news.
- Site: the WoW: Forever fishing guide has refreshed cover art and charts for catch rates and fishing zones.
- Site: “Find a guild” on /guilds answers sooner: a search reads the guild data once, the ladder counts members seen for its page in one read, the directory and the ladder load side by side, and a search by name counts only the matching guilds’ characters once 20261203150000_guilds_find_fast.sql is applied.
- Site: guilds have one home, the guilds section of Rankings, with one guild page each. One search finds a guild by the whole start of its name (2 to 24 letters) across Blizzard's API and the Everloot addon, with a realm filter that pages through every guild the addon saw on a realm; /guilds, its realm pages and /armory/guilds redirect there. A guild the addon saw joins Blizzard's guild of the same name in its realm's region and ruleset, unless addon guilds on two realms match it, and a hide on either spelling hides both; a guild only the addon knows keeps its page, marked "Not read from Blizzard yet", at an address that keeps accents. The public linked-character ranking is the only guild ladder: the Raid progress board and the two-install ladder on /guilds are gone, and a guild page says "Seen by the addon: N kills reported by members" after Blizzard's sections.
- Site: the in-game guild directory feed adds what the Armory has read of each guild (members read, level-60 count, average item level, the newest read, and the day Blizzard's guild roster was read), with a source on each figure and Blizzard's credit on the Armory ones, and a `generatedAt` stamp. Concurrent requests for a realm share one build, kept a minute. A guild or Armory hide or unhide, including one made by hand in the database, reaches every server copy within seconds. It has its own per-address limit of 200 requests an hour instead of sharing the bulk endpoints' 30, and, once its scope is switched on, its own 20,000-an-hour site-wide limit instead of sharing the uploads' 10,000.
- Desktop App: the guild directory refreshes on its own 30-minute timer, apart from dungeon progress, and writes its file every time: a realm whose list fails keeps its last list. A short Retry-After is waited out; a longer 429, or a retry that fails, stops the run, and the next run starts from the first realm it did not ask. Failures are logged under "guild directory". The written list stays readable for a day.
- Site: the gathering-for-gold cheat sheet is reviewed: it says Skinning zones come from kills of skinned creatures and that Fishing reports carry no skill, gives the 14-day rule for a missing market value, and is now indexed, in the sitemap and linked from /guides.
- Site: the quest list shows names in WoW yellow, brings level beside the name, and keeps name and ID lookup and removable active filters visible on phones.
- Site: wiki articles have section jumps, and dungeon and raid guides pair loading art with instance facts and an entrance map link when one location is available.
- Site: new chats in the signed-in workspace save to the account automatically. Existing browser histories remain accessible in Chat.
- Site: the Auction House leads with item lookup and market filters, shows the scan date and reporters behind each price and links directly to addon sales and scan sharing. Bag upgrades moves out of the main tool listings.

### Fixed
- Site: Glint shows the checked game build on flight follow-ups and returns the sourced flight facts if the AI answer names a conflicting build.
- Site: Glint's label on a flight follow-up names the place it looked up, for example "Lakeshire flight point: game files, unconfirmed."
- Site: when Blizzard leaves out the level of a worn item, the armory refresh now takes it from the game files, so item level and Gear Score can still be shown. An item the files do not know stays without a level.
- Site: Glint preserves the game-file uncertainty label when a follow-up resolves a flight destination from an earlier turn.
- Site: Glint keeps the faction and unlock details when a standalone flight question has a sourced answer.
- Site: when the knowledge archive does not open on the first try, Everloot's AI tools and the lore pages try again at once instead of saying it is unavailable for up to a minute.
- Site: names players report from a game in another language now show in English on the faction, achievement and quest chain pages; a faction the English game files do not name says so. Holidays show what is running now and the next date only where the game files give a repeat rule, and "Dates not confirmed" elsewhere; events that share a name are told apart. Titles show a sample name in gray instead of `<Name>`. The WoW: Forever page is written for players new to a game that is out. Armory set bonuses show their piece count once, and realm page titles no longer say "Forever" twice.
- Site: on the armory's character comparison the rank badges stay under their own character and the page no longer slides sideways. Either character can be swapped for another, and the shirt and tabard are left out.
- Site: Glint's free AI has more than one model to try. It stays inside its providers' free limits, moves to the next model when one is at its limit or does not answer, and shows as on or off without waiting for a new build.
- Site: mount pages open again. They, the mount list and the Mounts view of the collections tool now read the player-confirmed mounts from one small file, and say so when that file cannot be read, instead of calling every mount unconfirmed.
- Site: The Auction House opens on the realm scanned last, lists the most gold on sale first, and greys prices older than a week with an "Old price" label. A link shows all realms.
- Site: the Blizzard auction pages read a whole auction house at once. If the newest prices cannot be read, they show the last ones that were, with the time.
- Site: item compare shows the item level difference and the same player-reported numbers as the tooltips, marked unconfirmed until three installs agree, and both items fit on a phone. Weapon tooltips say "Damage not confirmed yet" instead of question marks.
- Site: gold, silver and copper look the same everywhere: coins with their numbers on the recipe planner, leveling guide, profit ranking, bag value, herb prices, price changes and upload report. The delivery calculator takes prices like 1g 27s 2c, marks the cheapest row and is split into Where, Crate and Bundles. (#1883, #1902)
- Site: armory character and compare pages no longer show an item level or Gear Score that the worn gear proves wrong. The number then comes from the known item levels, or the page says too few are known, and no gear rank is shown for it. A number that cannot be checked yet stays, with a note.
- Site: armory reads no longer store a far too low item level and Gear Score for a character whose item levels are mostly missing. The last number stays while the worn gear can still give it; else none is stored, so such a character does not pull down ranks and guild averages.
- Site: French Glint conversations show French dictation controls and default to French speech recognition.
- Site: Glint keeps archive-only NPC levels historical when a follow-up question names the NPC.
- Site: Glint adds French chat controls, sourced flight lookups, archive labels, and model fallbacks.
- Site: Glint keeps Spanish across chat controls, citations, evidence fallbacks and dungeon follow-ups, including in conversations that switch languages.
- Site: Glint reserves the free Nemotron model's output budget for writing when a checked Everloot lookup already has the answer. Checked Spanish replies now receive Spanish evidence labels.
- Site: Glint keeps historical NPC levels labelled when a follow-up lookup finds no current level.
- Site and MCP: Everloot checks current level evidence for common Spanish questions starting with “Qué nivel tiene” and “Cuál es el nivel”.
- Site: Glint keeps dated lore as context when a level is unrecorded and a lookup asks for the current level.
- Site: Glint separates historical links from current game evidence in source-only lookups, with English or Spanish source headings.
- Site and MCP: Glint keeps Spanish questions phrased as “¿Qué tan seguido … suelta …?” tied to the named loot source.
- Site: Glint shows the related sources heading in Spanish when a Spanish lookup finds historical references for an unrecorded answer.
- Site and MCP: Glint checks explicit drop-rate questions against the named item and source.
- Site: Glint keeps the game-file source date separate from the player-data refresh date in flight replies.
- Site: Glint explains missing records in Spanish when showing related archive pages and keeps archived levels separate from recorded levels.
- Site and MCP: further reading in answer sources follows the source ledger and points to Warcraft Wiki.
- Site: Glint repeats an explicitly named item and source when their drop rate is unrecorded.
- Site: Glint keeps the unconfirmed label when a reply relies entirely on checked game-file evidence.
- Site: Glint asks for the missing starting point or destination when a travel question leaves it unclear.
- Site and MCP: drop evidence shows the player-report confidence tier and distinguishes an unrecorded rate from zero.
- Site: Glint shows the evidence it found when a model reaches its reply limit partway through an answer.
- Site: Glint keeps flight destination answers in Spanish if the model cannot reply.
- Site: Glint gives a direct unknown drop-rate answer when the evidence contains no rate for the requested drop.
- Site and MCP: recipe thresholds use the stored profession snapshot so a lookup no longer replays all player uploads.
- Site: the public evidence tool answers Onyxia access questions from the raid guide so existing Desktop apps get the entry checklist too.
- Site: the Legacy planner is prerendered and refreshed hourly again; reading the private game-data bucket at build no longer turns the page dynamic.
- Site: the Legacy planner's perk effect text shows from the first deploy on: the site build now reads the private game-data bucket, so the prerendered page is not empty until its first hourly refresh.
- Site: the Legacy planner's Reset asks for a confirming press, the Changes Author menu counts the cards it would show, the home page's newly confirmed bosses carry the files' names instead of Encounter placeholders, and the lore landing's featured stories are Westfall, the Searing Gorge and Lordaeron.
- Site: The Changes feed shows rewritten hotfixes once on their update day, counts cards in its filters, and puts the build and hotfix count above the feed on phones.
- Site: wide news tables tell readers when to scroll sideways for more columns.
- Site: news byline separators stay with the preceding text when the byline wraps.
- Site: the Legacy perk planner marks starting perks, shows longer prerequisite arrows, explains unconfirmed point requirements in plain language, and lets you move between perks and change ranks with the keyboard.
- Site: profession guides keep restricted vendor patterns out of the default route and compare purchases after reusing materials crafted earlier in the plan.
- Site: realm item price pages load again instead of erroring (they read `?house=` while built as kept pages); a test stops any page from doing both (#1693).
- Site: the lore landing shows the full zones and locations count and stacks its category tiles on phones.
- Site: realm price pages name a CAMWOW realm as their heading does; a zone's quest table with no agreed NPC is captioned as reported quests; the talent hint reads "Next row: 5 more points in Balance"; rankings tables name their first column Class, Race or Faction; guild class links land on the roster; /guilds shows the newest read day on a phone; an object's items per loot window says stacks are counted (#1694).
- Site: the guild directory's date column is "Newest read", the latest read of the roster or any member, and its note says why it can be newer than the guild page's Roster read (#1685).
- Site: chart tables under "Show as a table" no longer hide their first row under the header; the realm price line leaves trimmed days off the line, breaks across gaps and shows its tooltip beside the day; dates and chart ticks on the home, guild, changes and rankings pages use the site's day form ("Nov 9"); a zone's Quests tab leaves out an all-unrecorded Giver or Turn-in column and reads on a phone; the upload preview names record kinds, realm price tables name the realm as shown, an NPC with a partly reported name says how many installs reported it, and the raid planner's buff counts add up to their total (#1688).
- Site: NPC and quest Level menus have a 61+ bracket so their counts add up; the item page's Auction House box says each price's scan day and when community scans are paused; rankings weeks, auction item pages, AH Ledger history, boss pages and /changes write days as "Nov 20, 2026"; home search suggestions span the field and button and show long names whole; a slot-filtered item category's heading names the slot; the guild gear tooltip is one sentence; quest-chain ledes, boss kill facts and the guild last-login note read naturally (#1680).
- Site: the upload page's sample is no longer sent or published; the made-up Forest Spider (NPC 1234) and its item 456 drop leave the NPC and drop pages (#1681).
- Site: the Auction House says when community scans are paused (the game stopped reporting realm names) and links current Blizzard prices; /changes labels later posts in a thread with their number and time; /news and the signed-in home show two same-title posts from one day as one row (#1673).
- Site: dates read one way per kind ("Nov 28, 2026, 03:11 UTC" for a time, "Nov 22, 2026" for a day) on rankings, census, players, guild, auction and AH Ledger pages and the item Sold by tab; quest and NPC filter menus say how many rows have no value recorded (#1674).
- Site: the phone menu's More… keeps keyboard focus on the first link it shows; /rankings census tables say counts are rounded; "1 quest" and "1 drop" in the singular; the Guilds by gear tooltip reads in one sentence; hovering an unnamed item asks for no card; search suggestions show long names on three lines; category titles name the slot filter; the Filter button beside a list's name box always shows; /guides shows its empty line before the community checklist (#1675).
- Site: the boss and dungeon lists, boss pages and their share images open faster on a cold server, reading the small stored instance file instead of the whole player-data set (#1676).
- Site: filter menus close when Tab moves focus out of them; the Filter button beside a name box is reachable with Tab; long search suggestions wrap to two lines instead of being cut; hover cards no longer open when they would only repeat the link's name; counts of one read "1 item" / "1 dungeon or raid"; the zone list explains dashes only at widths where the count columns show (#1669).
- Site: wording matches the numbers: one read-time form on /rankings and the armory; an item's "In short" counts the drop sources three installs confirm; the Sold by line gives each row's install count; guild Level 60 and last-login labels say what they count; census tables note rounding to 5; the empty /guides lede promises no list; /players names Skyborne as the census does (#1670).
- Site: NPC, quest, achievement and faction filter menus count with the other filters on (NPC Level and Reaction and quest Level menus gain counts); item category titles count what the list shows; the item Slot menu follows the character window's order; a spell list row no longer shows its ID twice on a phone (#1671).
- Site: guide pages promise no list until a guide is reviewed and /classes drops its empty guides column; "Not yet reported" no longer lists "reported title"; guild clears and boss thresholds are labelled; the Progress list explains plain names; the /guilds note folds behind "How this is counted"; guild last login names its source; rankings read times share one format; /about mentions the cookie notice; zone positions show one decimal (#1665).
- Site: item list filter menus count what each choice would list with the other filters on; a quality filter's item-level order is named above the list; an item's vendor zone no longer shows a raw zone id for a zone the site holds back; race trend lines each have their own colour and dash, matched in the legend (#1666).
- Site: older hotfix excerpts on /changes no longer show class, spec, Camping or Cooldown Manager headings mid-sentence, and a hotfix opens at its first change rather than a deployment notice when more is stored; blue posts drop "Classes <class>" headings (#1667).
- Site: ranking trend charts keep 11 px labels on phones and wide screens; their percent axis labels match the gridlines (0 / 8% / 16%); equal board scores draw equal bars (#1661).
- Site: a guild's Progression lists the same instances as a character's (no unnamed "Instance 3002", Naxxramas once, under Raids); an unconfirmed instance reads "open · instance unconfirmed" in one badge; the character list's title counts its world bosses; /guilds says why its members-read count can differ from the guild page's (#1662).
- Site: hotfix excerpts stored before the heading fix read as sentences (day as a lead-in, no section or class headings); "Not yet reported" facts are a plain line, not chips; the quest list header says untitled quests show their number; the boss legend names the ◇ marker; map labels stay clear of the map's controls and closing the phone List sheet drops view=list; "Your last realm" shows the realm's short name (#1663).
- Site: rankings charts keep readable labels on phones and wide screens; board scores line up on the right; "ilvl N" and "GS N" stay together on /players; a guild's "(N read)" no longer splits; a character's tabs wrap onto two lines on a phone instead of hiding past the edge (#1656).
- Site: the talent calculator's class name no longer runs under Copy link on a phone, and tree names never break mid-word; spell ranks sit on the name's line so class spell lists keep even rows; the raid planner's banner fills a wide window; the raid summary counts talent-only debuffs as "if talented" (#1657).
- Site: realms read "US1 · Realm 4 PvP" in sentences and hover titles; the auctions 7-day "—" explains itself to keyboard and screen-reader users; instance boss legends match their rows; profession specialisations drop the repeated profession name; hotfix excerpts skip their headings; the home "Newly confirmed" card leaves out unnamed facts; the bug-report button no longer covers tables or the footer (#1658).
- Site: armory guild and character pages read a small stored instance list for their progression instead of the whole aggregate set, so a fresh server instance answers sooner and stays under the memory limit (#1659).
- Site: the census daily chart keeps readable labels on phones; the rankings weekly chart steps in round numbers; best-of-class Gear Scores line up; "ilvl and GS" stays on one line; table footer links sit inside the card's edge; an empty armory board no longer stretches or links an empty list (#1652).
- Site: the spell list leaves out more of the files' test spells (names with Test as a word, such as "Editor Test Spell"); a spell page shows the rank the list gives it; spells sharing a name show their ID; runes, pet abilities, procs and talents no longer show a level 1 the files don't really give (#1653).
- Site: Auction House rows name the realm the same way on phones as on desktop; prices leave out zero coins ("2s", not "2s 0c"); the "7 days" dash says why there is no change; items the files give only an icon for show it; profession specialisations on Factions are grouped by profession (#1654).
- Site: rankings tables no longer hide their first row under the sticky header; armory boards leave zero counts unranked and name their filters when empty; compare shows "— (6/17)" with one note; /players and /rankings explain why Gear Score sits close to item level; the census chart uses round axis labels, marks today as "so far", and labels its headline tiles under a filter (#1649).
- Site: the world map no longer errors when you switch continents; vendor pins sit above NPC pins on zone maps; the spell list hides the game files' test spells (with a toggle) and shows each spell's rank and level; class spell lists show ranks and count the same spells as the class page; an achievement's criteria count matches its list; factions list profession specialisations apart; the raid planner says "Missing buffs and debuffs" and no longer cuts tree names; zone lore notes it may describe later expansions (#1650).
- Site: quest pages show the Warcraft Wiki blurb as its own paragraph; armory pages compute Ranked item level and Gear Score only from slots with a known level (and say when too few are known); dungeon pages say how many bosses are confirmed and which are waiting; the players list sets Hide apart from the name; item tooltips read "Shoulder, Cloth" (#1647).
- Site: /changes, its feed and What's new list posts by the day each card shows, so a hotfix posted after midnight UTC sits with its own day; Newer and Older on a post page follow that order and skip the post's own same-title replies (#1643).
- Site: armory characters stored without item levels show the game files' level for each item, and a ranked item level and Gear Score computed from them, each labelled (#1644).
- Site: quest pages label the Warcraft Wiki blurb as such and show it once; instance facts read "Bosses confirmed: 7 of 8" and say why an entrance is still unconfirmed; item lists explain wiki names once above the table; map links no longer leave a stray ": Zone at x, y" line; the AH Ledger history panel says when AH Ledger's history is unavailable (#1645).
- Site: zone pages' Items table names, colours and draws items as their item pages do; the sitemap lists each merged title once and the merged-away title page redirects to it; /search shows "Searching…" as soon as a new query is submitted (#1636).
- Site: /changes dates each card by the day its title names, shows a post made on both forums as one card even when the US and EU titles name different days, and a post page lists each post once across Newer/Older, Same day and More from (#1637).
- Site: titles sort by name and show the side of each PvP rank, achievements the files list twice appear once, the boss table matches its In short line, quality-filtered item lists open on the highest item level, quest pages show the objective first, list headers say what their counts cover, and the AH Ledger chart axis ignores a lone outlier (#1638).
- Site: guild last logins count from the roster read; item level and Gear Score notes are visible on phones; Progress names each instance once; talent arrows no longer point up; icon-only gear cards show the item level (#1639).
- Site: armory characters keep their item level and Gear Score now that Blizzard's API leaves item levels out (#1641).
- Site: the Blizzard auction house list for a house reads only that house's current rows instead of every stored day, so busy US houses load within the time limit once the database update is applied (#1631).
- Site: /guilds by average item level fills its page with guilds that have 10+ members read and counts only those; the armory Progress tab says "no kills synced" once and folds its notes and instance list, shows Naxxramas once under Raids and hides the unnamed map; Gear Score is explained as Everloot's weighted item level; armory talent tooltips say "From the game files (build …)" (#1632).
- Site: /changes shows a post made on both forums as one card even when the time zone or date wording differs, and puts several posts under one title that day in one card ("2 posts"); a post page whose stored text was cut short shows its twin's text, labelled; excerpts are body text; the header no longer marks Guides on /changes; news tags read as words (#1633).
- Site: terrain tabs name their items, a vendor with no limited stock says None, each title is listed once, the dungeon list's boss count matches the page ("7 of 8"), pet lists name the summon spell, Points hides when a page has none, missing talent counts read "several times", and chat answers drop unrelated lore and show readable source labels (#1634).
- Site: talent tooltips in the calculator and on armory pages show the amount for the rank you hold and the next rank's amount, read from the game's own curves (Wand Specialization 2/2 now says 25%, not 13%) (#1623).
- Site: the home page no longer shows empty panels for the first minutes after a deploy; a page drawn while a read failed is kept 10 seconds instead of five minutes, and What's new shows two same-day posts with one title as one row (#1624).
- Site: /guilds ranks the average item level order by guilds with 10+ members read; screen readers hear "amount not in the game files" instead of "[?]"; an unknown item level or Gear Score reads "—"; /players gets Region and Class columns; the guild page adds the level 60 average and says "Ladders start December 9"; the character page drops the Professions tab and folds the Progress caveats (#1625).
- Site: item lists, search and the title list drop more test and placeholder items; an unknown filter value shows the list with a note instead of a 404; the Source column stays under filters; New public facts and its feed use page names; search says it is still looking instead of staying blank; item sets show pieces and bonuses; lore snippets drop wiki markup (#1626).
- Site: dungeon pages count each boss once, not once per difficulty (Blackfathom Deeps 7, Sunken Temple 8), and list bosses in the game's order everywhere; vendor items seen at two prices show one row with the other price as a note; empty columns leave the faction, title and achievement lists (#1627).
- Site: pages drawn after a deploy without their data (news, feeds, posts, wiki and guide articles, auction item pages) refresh within seconds instead of serving that draw for up to an hour; a realm filtered to the wrong region says so in its header; chat answers without a key show their sources as a list (#1628).
- Site: /players filters both Skyborne races, guild rosters name Skyborne members, each Level 60 count says what it counts, the guild average item level order needs 10 members read, and a count of 0 shows no rank (#1608).
- Site: chat answers no longer start with a note meant for AI tools; a question Everloot's data can't answer says so plainly, and the place suggestion is now "Where is the Deadmines entrance?" (#1609).
- Site: each hotfix post on the changes page is titled with its own day, the US and EU copies of a day's hotfixes show as one entry, and a Blizzard News article is folded into its forum post instead of showing as an empty card (#1610).
- Site: the armory character page shows items the game files don't know by Blizzard's name with their own tooltip, labels its two item levels, names the source of boss kills and play history, drops the Test Dungeon, reads "1 boss", says "No talent points before level 10", writes talent lines without "[?]%", stops repeating professions, orders reputations by standing, and gives no rank to a count of 0 (#1611).
- Site: Auction House lists, bags and disenchanting name items again instead of "Item 8067"; the stored price boards were built without the game files' names (#1612, #1618).
- Site: pages no longer fetch database pages in the background, which could get you rate limited before you clicked anything (#1613).
- Site: Auction House pages agree on when the newest scan was, the week view explains a stale week instead of blank dates, the realm page's Region filter stays on the realm, the item page's AH Ledger history opens on its own house, the 60-day chart spans its dates, and counts, times, sales and the daily report read plainly (#1614).
- Site: zone maps show their lakes, towns and roads (the game's explored-area art); before, most zones were a blank basin under their pins. On /map, zone names move off the pins they used to cover (#1615).
- Site: quest lists open by level and hide Has rewards until a quest has agreed rewards; unnamed quests get a hover card; vendor prices drop zero coins and fold on phones; the item list gets a Sort menu and keeps its Source column; overview cards say what they count; internal difficulty names, raw set-bonus spell names and "0 points" achievements read as players see them (#1616).
- Site: search lists a zone, dungeon or NPC named by your text before items and spells, leaves out development leftovers, tells spell ranks apart and suggests queries that find something; spell pages link the recipe item that teaches them and item pages link their recipe spells (#1617).
- Site: the Newly and Recently confirmed panels name items and NPCs as their pages do; long code paths in policy and docs pages wrap on phones; the desktop app's chat no longer shows the lookup tool's notes (#1619).
- Site: NPC drop tables and dungeon loot show each item's icon, quality colour and name as its own page does, and the NPC list names NPCs by the Warcraft Wiki name their pages show (#1620).
- Site: talent tooltips show the rank held and a Next rank line and say where the files don't give per-rank amounts; the raid builder opens a filled slot's tree picker while placing and its Missing count adds up; census shares are labelled by the filter; class spell lists keep talents and runes apart; legacy perk trees are named by their top perk; every tool card has a game icon (#1621).
- Site: on phones the footer links and the search suggestions take a full 44 px tap, words in number columns ("Not read", "unrecorded") are set in the text face, and the Auction House page opens on its title (#1600).
- Site: item lists with level, required-level or binding filters, and the default order, use far less server time per view; pages are unchanged (#1601).
- Site: a fresh server instance now starts at about half its former memory (55 MB instead of 105 MB), so heavy pages are less likely to land on a newly started one (#1602).
- Site: armory character and guild pages no longer send a Server-Timing header (#1603).
- Site: profession pages send the shopping list its path and recipe items as ids and numbers, with each item name once; tailoring's page is 46 kB lighter (#1604).
- Site: item lists start faster on a fresh server: the names file is checked without a schema library, and later pages no longer sort the category for their search-index tag; pages are unchanged (#1605).
- Site: item tooltips leave zero coins out of the sell price, show the slot and kind on one line for items without game file stats, and space a set's name and bonuses as the game does (#1596).
- Site: on a phone the menu keeps focus and the page still, closes on Escape from anywhere and marks the page you are on; tab rows keep the open tab in view and show an arrow when there are more tabs; filter choices are 44 px tap targets (#1598).
- Site: spell pages, the spell list, class spell lists and item Use lines show each spell's icon (Heroic Strike and Healing Potion had none) (#1592).
- Site: each server instance now keeps the asset manifest's ~32,000 spell icons in about a sixth of the memory and parses them about three times faster, with the same icons on every page (#1594).
- Site: quest and NPC pages no longer say nobody reported them while showing agreed facts, an NPC with no agreed spot takes its zone from where players looted its kills, and the guild and player sort menus name the chosen order once (#1585).
- Site: page titles no longer sit lower on some pages, Lore and build-change sections on database pages use the same heading size as the sections around them, and search shows a heading for its Characters and Guilds results (#1587).
- Site: profession pages load about half the bytes (alchemy 901 → about 450 kB) with no visible change; the recipe and AH Ledger margin rows are sent once as data instead of twice as markup (#1588).
- Site: the first page a new server instance renders needs about a fifth less memory; the stored aggregates are read as ASCII text and parsed without a reviver, and names files are kept only as the names built from them (#1581).
- Site: profession, guild, NPC and map data files need less memory and time to read on a new server instance (#1583).
- Site: auction browse and realm pages are about 40% lighter (760 kB → 450 kB of HTML for 50 rows): coins come from one shared drawing and price cells carry only their amounts. They look the same (#1573).
- Site: the armory character page's facts strip sits right under the header, the spec cards sit beside the professions on wide screens, and words like "points" and "3 days ago" are no longer set in the number font (#1574).
- Site: a burst of item pages no longer runs the server out of memory; pages that need the same game-data file at once share one read of it (#1577).
- Site: armory character pages load faster: they no longer load the whole game-file item layer to name an equipped item's type and slot (#1567).
- Site: pages load faster on a fresh server: the item lists, search, home page and database hub no longer load the whole game-file layer, and pages without a signed-in session no longer load the sign-in library (#1569).
- Site: auction house pages use less server time, mostly in the minutes after new prices arrive (#1571).
- Site: achievements no longer list the game files' development rows, points read "1 point", and the category overview folds on phones (#1558).
- Site: armory character and guild pages send a Server-Timing header with each read's duration, and start every address-keyed read with the first one (#1559, #1561).
- Site: the character overview puts the Blizzard credit under the facts strip and stacks the specs and professions, so no empty band or blank area is left (#1547).
- Site: armory character pages load about twice as fast: the reads run side by side, the facts are read once, and tabs other than Talents load when first opened (#1550).
- Site: spell facts leave out empty counts, and page summaries say where a name comes from instead of always "Players agree on the name" (#1555).
- Site: ranks tell the truth once migration `20261126110000_armory_honest_ranks.sql` is applied: tied characters read "#6 (tied with 9) of 20,943 · top 0.1%" and share their board rank, and the guild gear board counts guilds with at least 5 members read; until then ranks read as before (#1539).
- Site: the page links under a list have their own name for screen readers, and the list filters are sent once instead of twice, so /database/items loads about a fifth less data (#1540).
- Site: the "Report a bug" button is a small icon in the corner that shows its words on hover or focus, and the page end keeps room for it, so it no longer covers headings, rows or footer links.
- Site: item, NPC, zone and instance pages load 12 to 15 kB less compressed script (the switched-off comments and screenshots code no longer rides along), and screen readers get distinct names for search boxes and tables plus map links whose name starts with the words on screen.
- Site: hover cards and the chat's item card load from /card instead of the challenged /database/ path, so they work for every visitor; gear and items the game files give only an icon for show that icon, marked unconfirmed, instead of a question mark; recipe reagents link their item pages.
- Site: on /chat the floating Report a bug pill no longer covers the composer or the conversation list from tablet width up; the chat toolbar opens the report instead (#1277).
- Site: the blue-post tracker no longer stalls on a long thread. A run cut off while following a thread's chain of tracked posts saves how far it got, so the next run continues instead of starting over. `?rescanSince=` on the cron route re-reads posts the reader passed before.
- Site: coin amounts group their thousands (1,234,567g), and a character's Gold section is dated once, by its heading.
- Site: armory character pages show their board ranks again; a rank on one of the new play history boards had made the page drop them all.
- Site: lore pages drop the doubled spaces the wiki's source had but never showed, leave no gap where footnotes or race icons sat side by side, show `{{-}}` as its dash and `{{Race|…|notext}}` as only its icon, so far fewer pages are marked damaged.
- Site: the Privacy Policy points to Settings, where API keys, linked characters and synced data now live, instead of the old account page.
- Site: while no guide is reviewed, `/guides`, `/classes` and each class page share one empty state that says what a reviewed guide is and how to offer one, linking the guide contract, the Talent calculator and the Guide submission form (#971).
- Site: the scheduled jobs run on the cron Worker (`everloot-cron`); the site Worker keeps only the operations summary (`EVERLOOT_CRON_WORKER` is "1" in `web/wrangler.jsonc`).
- Site: the snapshot cron lets go of each file it read before the next step (the stores kept every one for pages, and together they outgrew the Worker), and writes its heartbeat before the auction reports and Auction House boards, its two largest steps (#1354).
- Site: the snapshot cron also lets go of the corpus copies kept outside the stores: the last public copy of the corpus, the shared aggregate set and the item and guild memos. One run kept the corpus to its end, and a run with new uploads outgrew the Worker before its heartbeat (#1354).
- Site: the snapshot cron lets go of the corpus it wrote before the rollups, and works out the coverage score after its heartbeat. The score is stamped with the snapshot's time like the stored views, so a run with nothing new rewrites one that a failed run left behind. Runs with new uploads ran out of memory in the coverage step before the heartbeat (#1354).
- Site: the snapshot cron builds the guild ladder after its heartbeat, too. A run with new uploads wrote every stored view and then ran out of memory there; an idle run rewrites a ladder stamped by an older snapshot (#1354).
- Site: the snapshot cron writes its heartbeat once the corpus, the rollups and the settled list are current, before the stored views. A run with new uploads ran out of memory in the views and left `/api/health` stale; each view already catches up on an idle run (#1354).
- Site: the census is stored as one file per UTC day with a small index, and the snapshot cron reads and rewrites only the days its new uploads fall on, about 1.5 MB instead of the whole 17.9 MB file. Runs with new uploads ran the cron Worker out of memory in the census and settled-list steps and left `/api/health` stale (#1354).
- Site: the snapshot cron writes its heartbeat once the corpus and the rollups are current, and builds the settled list after it from the corpus the stored views share, stamped with the snapshot and the ISO week. Read again on its own before the heartbeat, the settled list ran runs with new uploads out of memory and left `/api/health` stale (#1354).
- Site: `search_knowledge`, `search`, `get_by_name`, `get_entity` and `fetch` find agreed item, NPC, quest and object names in the facts the cron already stores for the pages, and read the corpus only when that file is missing. Each fresh site Worker replayed the whole corpus for its first gameplay lookup (#1354).
- Site: the committed client layer is read as it is instead of being parsed again at load, which kept a second copy of its 47,920 edges and 31,981 items in every Worker that imports it. A test holds the file to the schema and checks that parsing changes nothing. The snapshot cron's modules hold 29.6 MB less heap once loaded, in a Node measurement (#1354).
- Site: the stored views, the guild ladder, the Auction House boards, the coverage score and the auction reports can be built by a scheduled GitHub Actions job (`npm run stored-views`, every quarter hour) instead of the cron Worker, whose 128 MB ran out partway through them on runs with new uploads. The job is off until the `STORED_VIEWS_JOB` variable is on, and the cron Worker hands them over with `EVERLOOT_STORED_VIEWS=job` (docs/OPERATIONS.md, "The stored-views job", #1354).
- Site: a snapshot cron run that added uploads starts the stored-views job right after its heartbeat, through GitHub's workflow_dispatch API, so the views follow new data within a couple of minutes. GitHub started the job's scheduled runs late or not at all; the schedule stays as a backstop (#1354).
- Site: the stored-views job now builds the stored views, the guild ladder, the Auction House boards, the coverage score and the auction reports; the snapshot cron ends at its heartbeat, so the cron Worker no longer builds them in its 128 MB on runs with new uploads. The cron also starts the job after a run that folded a rollup and once an hour (#1354).
- Site: `/api/health` reports the stored-views job beside the snapshot: when its last run finished, which views it could not write, and when the token the cron starts it with expires. The Site health check opens its issue when the views stop, a view fails, or the token has under a week left; each run also records how long every view took (#1354).
- Site: the stored-views job tries a failed view once more before it counts the run as failed, so a dropped connection no longer turns a run red (#1354).
- Site: a snapshot cron run with uploads to fold hands them to the stored-views job, which folds them into the corpus and the rollups on a GitHub runner, then builds the views. The cron Worker ran out of memory about once an hour holding the whole corpus to write it. Runs with nothing to fold, and runs GitHub will not start, still fold on the Worker. Each job run also deletes corpus parts that runs which died partway left behind (#1354).
- Site: Everloot keeps its own numbers per day: uploads, records by kind, contributors, the market's realms, houses and items, and the coverage counts. The stored-views job freezes each day after midnight UTC, the first write fills in earlier days from capture times, and `GET /api/history` serves the series (documented at /docs/api/history). Counts only, nothing named (#1354).
- Site: the daily history now appends each new day. It read the file compressed, so R2 answered with a weak ETag that no conditional write accepts, and every day after the first was refused without a word; a refused write now fails the job run so the health check shows it (#1354).
- Site: the database pages no longer parse every raw NPC sighting. The stored-views job stores what the agreement rules give each NPC (name, map pins, level, reaction, type, rank) in a 0.7 MB file and leaves the 12 MB of sightings out of the aggregates file, which drops from 19.4 MB to 7.4 MB; the pages show the same NPCs, quests, vendors and zones as before.
- Site: the rankings pages read the weeks they draw from a 20 KB file the stored-views job stores, instead of parsing all 59,000 stored census rows on the site Worker; /rankings was the last page to answer 503 in the deploy warm-up (#1354).
- Site: the snapshot cron starts the site-health check once an hour. GitHub ran its 15-minute schedule only 4 times in a day, so an alarm on stale views, a failing job or an expiring token could lag by hours (#1354).
- Site: when the stored-views job's heartbeat is stale, the snapshot cron starts the job before folding the uploads itself. After a 70-minute outage on 2026-11-23 the backlog was more than the cron Worker could fold, and each run ran out of memory without starting the job, so the heartbeat never recovered until the job was started by hand (#1354).
- Site: the farming page and the Tailoring, Leatherworking and Skinning pages read the zones behind each mob farm from a few-KB file the stored-views job stores, instead of parsing the 19 MB aggregates on every fresh server instance. Every out-of-memory error the site logged in a tail on 2026-11-22 was the Tailoring page (#1354).
- Site: the corpus snapshot is stored in parts under `snapshots/corpus/` with `snapshots/corpus.json` listing them, and the cron's work check reads only that list. Read whole, the 31 MB file needed about 107 MB of the Worker's 128 MB before any work began, so every snapshot run since 13:20 UTC on 2026-11-19 ran out of memory and `/api/health` answered stale (#1354).
- Site: public drop sources can carry a name from two installs that report exactly the same name, when none disagree; rates still require three installs.
- Site: empty NPC, vendor, quest and object tabs all say what would fill them (3 installs agreeing), in one shared set of sentences, and the vendors list says a vendor is listed once 3 installs agree on an item and its price.
- Site: the public MCP, /api/tools and the changes pages hold one copy of the uploads and the patch-notes timeline per server instance instead of one per request, which ran the site out of memory and answered 503; the MCP coverage tool says "not measured yet" when no stored score can be read instead of working it out from every report.
- Site: the coverage pages (/database/coverage and each zone's) show the score and plateau the data update stores, instead of working them out from every report on each visit, which could make the page fail to load. Until the next data update stores the plateau, the page says it is not measured yet.
- Site: the Blizzard character lookup on /search finds real characters: it waits up to 4 s instead of 1.8 s (every live hit ran out of time), and a character Blizzard finds after that is still stored, so searching again lists it.
- Site: character search finds a Forever character by first name, surname or full name (“Volvik Morningstar”), and the header and /search list armory characters with their region. Surnames and full names need the 20261117140000 migration.
- Site: terrain page and zone and dungeon Terrain links load on click instead of prefetching into the edge rate limit.
- Site: disenchant bands read build 1.60.1.70959 like the rest of the game data (they still named 70938 after the build refresh).
- Site: Database list links load on click instead of prefetching into the edge rate limit.
- Site: on phones the "Report a bug" pill no longer covers the map's Categories tab and the first table row: it shows from the md width up, and the phone menu's More group has Report a bug.
- Site: Chat's first suggested question is "Where is Hogger?", which Everloot's data answers, in place of a drop question that only said drop data was unavailable.
- Site: profession recipe tables, the item page's Sold by, Created by and Used in tabs, database links in tables and the Auction House result rows load on click instead of prefetching every link as the page opens, which ran into the edge rate limit and could refuse the first click.
- Site: Herbs opens with gathering areas, with new Forever Herbalism crafts below them.
- Site: recover interrupted blue-post scans, include Forever bug-report announcements, and read linked Blizzard News announcement metadata.
- Site: bulk exports omit an unconfigured or unreachable corpus with a diagnostic instead of presenting it as an empty dataset.
- Site: the armory no longer drops a character whose gear includes an item Blizzard sends without an item level (a common head item, seen 11/17); the item is kept with no level and counts as an empty slot in the item level and gear score.
- Site: news cards and bylines name Everloot, not everloot.app, as the source of a post that cites the site's own pages.
- Site: the MCP methodology describes drop rates as a share of recorded loot windows, including its measured-zero example.
- Site: loot-table notes and open-data descriptions warn that rates can read high before the drops restart, and switch to counted-empty-window wording when a drops recheck scope exists.
- Site: find lore pages from nearby title spellings in the MCP search tools and chat answers, including Leroy Jenkins.
- Site: bag upgrade pickers offer publicly priced sizes and preserve bags selected in saved links, without suggesting unpriced test containers.
- Docs: the project overview links current downloads and explains paired addon/Desktop App updates for community prices.
- Site: malformed URL fragments keep the default or current database tab usable, including click and keyboard navigation.
- Site: find public chests and gathering nodes by agreed name in search, suggestions and the object list, with links to every match.
- Site: the armory loads no ads or analytics: AdSense Auto ads was filling its pages, which show Blizzard API data. A move to it from another page now loads a new document, like the Blizzard auction page.
- Site: auction prices keep updating when the market rollup is full: the oldest open scan day closes early (its public prices kept) instead of new scans being refused, one uploader cannot take more than a third of the room, and dropped scans no longer leave empty days behind.
- Site: avoid compiling game-file name matchers for absent ASCII names when answering sourced questions, reducing cold-start CPU work.
- Site: the header shows the build whose files the site reads and the newest build seen, each linked to what it means.
- Site: /api/suggest spends the per-IP quota and shares one edge cache entry for `Thunder` and `thunder `, the coverage 400 and waitlist 503 are `no-store` (the 503 adds `Retry-After`), and the docs list every route that sends CORS from one file.
- Site: when a database or tools page can't be read, you now get a "Database unavailable" or "Tool unavailable" page that says it could not be read, not that it is empty, with a Try again button and a link back to the section, instead of the generic error page.
- Site: item list pagination is crawlable while filter URLs stay blocked.
- Site: the stored profession and map views work out the derived profession steps and the recheck list on read, so a
  deploy that changes either shows at once; an idle cron run rewrites a view built from an older snapshot, and the
  cron reads the corpus once for all the stored views it writes.
- Site: /database splits its rows into "Seen by players" and "From the game files", says after launch that a row fills when 3 installs agree, and drops the Guilds lookup row (the Tools menu has it).
- MCP: `market_value` and `auction_history` read a realm the same way. A name that is the end of exactly one realm's
  full name (`US1 Realm 4 PvP`) answers for that realm (`CAMWOW US1 Realm 4 PvP`) and says so; a name that ends several,
  or that no scan uses, answers ambiguous or unknown with the closest realms to ask with, instead of "No public market
  value"; an ambiguous name returns no price at all, not even from browsing history stored under the name as typed.
  `auction_history` lists the public full-scan days `market_value` values the item by, and its browsing days follow the
  market's rule, so a day Everloot's own installs scanned is public under 3 and says so. Before, it answered "Price
  unrecorded" for days `market_value` listed.
- Knowledge base: a self-hosted MCP server and `coverage-report` read the whole public corpus again. The reader stopped
  at 50 pages and 2 MB in all, and the feed is now about 98 pages and 13 MB; the limits are per page with a high total
  guard. Without a key the site allows 30 requests an hour, so a rate-limited read now says to set `EVERLOOT_API_KEY`.
- Site: title pages and lists no longer show the game's raw `%s`: the name reads "Bloodsail Admiral <Name>", the address
  drops the trailing `-s` (`/database/titles/144-bloodsail-admiral`) and the old address redirects to the new one.
- Site: the schemas page marks the three shapes that describe a bulk-export file rather than an endpoint and says that
  `reporters` in the API and MCP shapes is the count the open-data files call `installs`; the API page names the routes
  its own pages fetch (/api/map/pins, /api/suggest) as outside the OpenAPI contract. The open-data notes say the same.
- Site: profession pages and map pins read files the snapshot cron writes instead of replaying the corpus on each request.
- Site: the tools catalogue supplies the menu, uses Collections and Guild board, and farming no longer asks for a launch notification.
- Site: a database address with an id nothing knows (an item or NPC such as /database/items/999999) answers its 404 with a
  body again: the heading, "No report for this id yet; three installs make it public" with the addon link, and a search box
  prefilled with the id. The site 404 leads with the same search box, prefilled with the last part of the address tried.
- Site: the zones list and the dungeons and raids list take a name in the box and sort from their column headers
  (`/database/zones?q=dur&sort=name`, `/database/instances?sort=-level`), as the NPC list does; the zones are one
  table with a Continent column. The objects list sorts by name first, and an object with no agreed name says
  "no agreed name yet" beside its id. A spell list whose names were not read says so for its build, with no addon
  link. The coverage list and the item lists read the same query and page size as the other lists.
- Site: an Auction House price page for an item with no public name says why under its title: a name shows once
  three installs report the same one, or when the game files and the Warcraft Wiki agree on one. The title stays
  "Item N" and the prices stand. Before, the page gave the id and the prices with no reason.
- Site: the achievement, title, faction and quest chain lists, the farming and profession pages and the scoring method say
  a fact is confirmed by three installs, not three players, as the upload guide has it; the install count is one column,
  "Installs", on every table (it was "Install IDs" on objects and drops and "Reporters" on NPCs, items and vendors); and
  the coverage, instance and item pages count "n of 3 installs" from the meter's own labels instead of a written 3.
- Site: an addon page typed in the wrong case, and the four retired tool addresses (/tools/database, /tools/completionist,
  /tools/guild-tracker, /tools/profession-planner), answer a permanent 308 like every other moved address on the site.
  Before, they answered a temporary 307, so a crawler kept asking for the old address.
- Site: Shared breadcrumbs cover the missing pages, professions and utility forms.
- Site: a faction page says whether the faction is a header of the reputation pane (Yes or No) and names its parent
  faction from the game files, with the id shown once; a header with no standing of its own is noindex and out of the
  sitemap. Faction, achievement and instance pages take the item pages' title, "Ironforge – WoW Forever faction".
- Site: a spell page's tab reads "Spell 1 · Everloot" once; its title went around the shared page metadata, so the
  layout added the brand a second time, and it had no Open Graph or Twitter card. The title check now covers the route.
- Site: a named spell page is titled "Blizzard – WoW Forever spell" with a description that names it, and its Creates,
  Costs and Taught by sections no longer say "Get the addon" or show the agreement meter: those relations are the game
  files' own, so an empty one is left out and a spell the files relate to nothing gets one line naming the build read.
- Site: an Auction House item page and the MCP `auction_history` tool read the daily prices from a file the snapshot
  cron writes, instead of replaying the whole corpus on each request. The values are the same; with no file yet (the
  first minutes after a deploy) they read the corpus as before, and with neither readable they still say unrecorded.
- Site: every public database list and detail page (NPCs, quests, objects, vendors, spells, achievements, titles, factions,
  quest chains, drops, coverage), the census and the rankings are kept at the CDN for five minutes like the profession pages,
  and the database index, zones and instances come down from an hour to the same five minutes, so a page drawn while
  storage was unreachable is replaced within minutes. Items and the map keep their hour.
- Web: the accessibility page describes the motion the site has, Glint included, instead of only 150 ms fades, and the
- Site: the accessibility page describes the motion the site has, Glint included, instead of only 150 ms fades, and the
  accessibility, terms, privacy and rankings dates use the site's one date format (November 4, 2026).
- Site: an addon page, title and download links exist only for an addon the owner approved (the curated source map or the
  ecosystem registry). Before, any addon three installs reported got a page, and its title came from the uploads. The
  usage board at /addons/popular still counts what players run, and links only the approved ones.
- Site: the public-page cache keeps its pages across a deploy that changes nothing they show. Its versions are computed
  from the build itself (the rendering source, the dependencies, the files a page names under `_next/static`, the
  Worker's switches) and ship inside the Worker bundle; an API-only or test-only change keeps the cache, and a changed
  script, style or page starts a new one. A name repeated in the query keeps its order in the cache key, and the
  sign-in, sign-up, password-reset, `/me` and auth routes are never read from or stored in it.
- Site and MCP: chat search reads a misspelled place or word as its common spelling and says so: "does thunderbluff have
  a zeppeling?" is read as "thunder bluff" and "zeppelin" and finds The Zephyr instead of unrelated lore. Names from the
  game files are never respelled. "learn mining in orgrimmar" finds the trainer, "what dungeon at level 30" lists the
  dungeons near that level from the map entrances, a page named in the question opens with its first sentence, and
  flight masters show only when the question is about flying or that place. Spanish price questions ("cuánto cuesta
  linen cloth") go to the price lookup, and the chat no longer opens with the archive note meant for AI clients.
- CurseForge: an Alpha release uploads as a CurseForge Beta, named "Everloot <version> Beta". CurseForge's Files tab hides
  alpha files unless a visitor ticks "Show alpha files", so with every file an Alpha it read "No Results". GitHub still marks
  the release a pre-release, and the site still calls the addon an Alpha.
- Site: a realm whose name ends in RP-PvP written as one word ("CAMWOW US1 Realm 9 RPPVP", as players copied Forever's
  realm list) is filed under RP-PvP on the Auction House instead of "Realms not mapped yet".
- Site: the separator between the facts under an Auction House title reads "·", not "Â·".
- Site and MCP: recipe skill ranges agree on the recipe id the trade-skill window reports, not the recipe's name, so an
  install on a Spanish client ("Peletería") counts toward the same range as English ones. A recipe the game files list
  is published under the files' English profession name, with the recipe name and reagents English clients showed.
- Site: search finds dungeons and raids by name, with or without the leading "The", and an exact name puts the instance page
  first: "deadmines" now opens with `/database/instances/36-deadmines`. The group of wiki pages is headed Wiki, not Guides,
  so it no longer reads as the reviewed class guides at `/guides`.
- Site: the Auction House tab reads "All houses", not "Allhouses"; an instance's difficulties from the game files name each
  difficulty once (the Deadmines: "Normal, Infinite", not "Normal, Normal, Infinite"); the map's Zones row shows a small map
  mark instead of an empty square that looked like a second checkbox. The talent copy says addon 0.3.13 and later load the
  spend order from a link, and the "live-client verification is pending" note comes from one flag.
- Site: an instance page whose bosses no install has confirmed lists them by name with the unconfirmed marker, not four
  columns of [?]; on a phone the bosses table fits the screen. The entrance the game files give is labelled as such. On
  `/wow-forever` the race and class tables use the page's full width, so they no longer scroll on a laptop screen.
- Site: search finds Everloot's own published guides (the dungeon and raid pages) by title, with or without the leading
  "The", in a Guides group above the lore archive. Before, "Deadmines" found a cleaver and archive pages but not the guide.
- Site: `/ask` sends the visitor to the chat at `/chat` instead of a 404; the addon's command and the header both say Ask.
- Site: the talent calculator no longer asks for the account's saved builds when no one is signed in, so a signed-out
  visit leaves no 401 in the browser console. Save still offers sign-in as before.
- Addon and companion: when `/ask` cannot be answered (the companion offline, no model set up), the reason is shown once and
  the question stays queued, so the retry's answer still reaches the game. Before, the question was dropped and a later answer never
  appeared. After each `/reload` the addon says how many questions are still waiting. Needs the next addon and Desktop App
  releases; each half is harmless without the other.
- Site: without a key, `/api/tools/{tool}` (what the site's chat calls for each answer) counts against the MCP server's
  200 requests an hour per address instead of the bulk endpoints' 30, so a signed-out chat no longer runs out after a
  dozen questions. A key is counted as before.
- Site: `/addon` links the CurseForge project beside the zip download ("Get it on CurseForge"), counted as an
  `addon_download` to CurseForge like the other download links. The same tested zip is uploaded there on each release.
- Site: a saved build's short link (`/b/<slug>`) reads the store once per visit, for the page and its metadata together,
  instead of twice. The short "Storage unreachable" notice on the collections, guild board, gold ledger, census, addon,
  popular addons and profession pages is one shared constant beside the long one.
- Site: `/sitemap.xml` answers 503, uncached, while the instance store or the item names cannot be read, as it already
  did for the world facts and the census, instead of a sitemap without the dungeon pages and item categories that the
  CDN kept for an hour.

- Site: /addons and the addon tracker's Rising board count a star change over the same window, the 7 days before
  the newest daily count, and print it the same way ("+21 since 2026-10-28"); before, one counted from the snapshot
  and the other from the clock, so they disagreed. Both pages say when the GitHub facts are older than 26 hours.
- Site: auction prices no longer blend auction houses. Every scan now counts for its own house only (the house it read,
  else its scanner's faction), and the Auction House pages, the item box, `market_value` and the chat show each house's
  price apart and name it; "All houses" lists every house's rows side by side. `/api/market/prices` without `house`
  answers only from scans that recorded no house. Days folded before this change still mix houses until they age out.
- Site: the local gold ledger keeps two characters with the same name and realm from different installs apart.
- Site: the home page banner no longer makes the page a few pixels wider than the window on a computer with a
  scrollbar, so the page has nothing to scroll sideways at any width.
- Knowledge base: open data drop rates and measured zeros follow the same recheck cutoffs as the site, leaving other exported facts and corpus counts unchanged.
- Site: the blue-post tracker's scheduled run stops starting requests after 15 seconds and saves where it got to, and every storage call has a time limit. A busy pass of up to 40 polite requests could outlast the platform's limit and be cut off before it saved anything, so it repeated the same work every run and never advanced.
- Site: the blue-post tracker's scheduled run times itself from its start, not from after the stored posts are read: it starts no request after 11 seconds, and the two saves at the end share what is left of a 25-second budget (at least 6 seconds). A slow read could push the work and both saves (up to 10 seconds each) past the 30 seconds after which the platform cancels the run.
- Site: a HEAD request for an Auction House page that has no stored copy is answered from the URL, without rendering the page. Crawlers ask HEAD of thousands of realm and item addresses, and each one rendered the whole page (seconds of CPU) to send back no body. A URL the page would redirect or answer 404, or a list page with filters, still goes to the page.
- Site: the market rollup the Auction House pages read is read once at a time, with a time limit. Pages that arrived together each downloaded and parsed the whole file, which filled the isolate's memory and asked R2 for one object many times over; a read that never answered held its page until the platform cut it off. When the rollup cannot be read, the copy already held answers for up to an hour instead of the page saying the market is unrecorded. Every R2 call the upload store makes now has a time limit (25 seconds to read, 45 to write).
- Site: the Auction House's background page refresh is tried twice, not six times, when it fails. Each try rendered the page again, and a page that outlasts the queue's 10-second limit failed every time (`NEXT_CACHE_DO_QUEUE_MAX_RETRIES`).
- Site: the snapshot job holds less of the corpus in memory while it extends the snapshot. It drops the parsed old snapshot once its events are replayed, and the rollups that run after it (item view, aggregates, auction history, professions, map pins, database activity) read the state it just wrote instead of downloading and parsing the same file again. On a 20 MB synthetic snapshot the memory still held mid-run falls by about 28 MB (39 to 11 MB while the new uploads are read, 60 to 31 MB at the write), and a second read of the file is gone.
- Site: search links every matching achievement, faction, title, quest chain, zone and instance through bounded result pages.
- MCP: Price answers identify their auction house, with an unknown faction when only the realm is recorded.
- Site: the loot observations table sorts frequency by its 95% Wilson lower bound while still showing the observed share.
- Site: news articles with item links render with live item data after a deploy, and retry sooner if the icons and quality data could not be read.
- Site: /changes lists a WoW: Forever build once when the beta product serves a version WoW: Forever already had, and "Latest build" stays on the newest version instead of the repeat.
- Site: the addon page describes the 0.3.36 release under its heading instead of 0.3.30's, and a test fails when addon/Everloot.toc moves to a version the summary does not describe.
- Site: a boss tied to its creature by loot timing shows that creature's loot on its Loot tab and NPC page. The drops restart of 2026-11-17 no longer hides the older boss loot windows the tie counted, so Oggleflint no longer reads "Nobody has looted this NPC" beside three installs' kills.
- Site and tools: the talent calculator applies the Balance hotfix to the 71139 catalog, shows the reviewed Blizzard hotfix date, and flags the reused Moonfury slot for older plans.
- Site: Chat and the public evidence tool give sourced answers for faction flight paths, the Artisan Cooking unlock, Onyxia's amulet requirement and Craftsman's Writ rewards, and identify questions that explicitly ask about Retail.
- Knowledge base: Chat and the public evidence tool answer named flight destinations, profession questions, and Onyxia's raid level. They explain dungeon shorthand and report a recorded zero riding-skill requirement for mount types that have one.

### Changed
- Site: rankings use class colours, faction swatches, relative value bars, linked guild names and keyboard-accessible metric explanations with each character's read time.
- Site: a search lists up to five results per type with a quest's level, side and category and an NPC's level, type, zone and drop count beside the name; the tab row opens each type's database list with the query applied (Characters and Guilds included), a scoped search lands on that list, and the lists find a name by its words in any order or past a small typo, exact names first; the empty search page lists all fifteen kinds a search covers, and an old lore-list link lands on the lore list's own address.
- Site: the MCP page tools and GET /api/tools/{tool} (item, NPC, quest, vendor and object pages, entity relations) read the cron's stored aggregate set, the file the pages already keep, instead of replaying every upload on a fresh server instance (#1354).
- Site: the search and the search box suggestions read the names they match from one small file the snapshot cron writes beside the aggregates (`snapshots/search-names.json`), so a fresh server instance no longer downloads and parses the whole aggregate set for a keystroke; without the file they read the aggregates as before.
- Site: the phone menu's search box suggests pages as you type, the same field as the bar's, instead of a plain box with no suggestions.
- Site: cards, icons and copy buttons look and behave the same everywhere; small corners, captions and line lengths follow the site's sizes.
- Site: the Auction House, a realm's prices, Bag upgrades and Disenchanting open faster: the price boards are worked out once each time new scans come in, not again for every visit.
- Site: the armory crawl fails its hourly job only when 3 Blizzard rows or 1% of the rows it read fail (fewer are deferred for 7 days and shown as a warning), still fails at once when storage refuses a row, and names the response field that broke, never the character.
- Site: the open data download page (/database/download) is now built ahead and refreshed every five minutes, so it opens without waiting on the export's manifest; every other page keeps the freshness it had.
- Site: Settings is one page with Profile, Characters & sync, Privacy, Integrations, API keys and Danger zone; /account and its old links land in the right section. Integrations shows each app's status, a How to connect drawer for the Desktop App, Claude and ChatGPT, and each live key as Connected with when it was last used and Disconnect. Claude and ChatGPT connect without a key, so they show as Not tracked rather than Connected (#1278).
- Site: item, NPC, quest and zone pages lead with what is known: a relation tab with no rows is left out (one line in place of the strip when none has rows), an item names up to three places to get it in its quick facts and shows auction prices after its relations, and a zone lists what players confirmed before its lore and a closed Terrain section.
- Site: the Blizzard character lookup on /search is switched on: a full "First Surname" nobody has stored is looked up in the US, then the EU, within its per-address and site-wide limits.
- Site: pages load their names and catalogue once per request; a title page, for one, read its catalogue twice.
- Site: the Auction House, bag upgrades, disenchanting and the AH Ledger crafting margins on profession pages share one realm and house picker: a realm menu and a tab per auction house, with the same `realm` and `house` in every link. This browser remembers your last realm and opens it when a page has none (the all-realms list offers a link instead); older links, including the margins' `?market=`, keep working.
- Site: the Auction House box on an item's database page reads that one item's prices instead of building every realm's board.
- Site: an armory character's gear is laid out like the game's character window, armour on the left, the rest on the right and weapons below, and every equipped slot shows its icon in its quality colour (the question mark where the game files have no art). The page has one Blizzard credit line at the top, and achievements show the newest five with the rest grouped by category under a closed section.
- Site: guilds Blizzard reports as disbanded (named DELETED) are left out of the guild directory, its sorts and the armory's guild counts.
- Site: while a week is still running, the rankings headline compares it with the same days of last week rather than the whole week, and the census class table colours each class's share bar in its class colour.
- Site: signed-in visitors now get the shared cached copy of the Auction House browse, realm and item price pages, which read no cookie, instead of a fresh render on every visit.
- Site: /changes reads as one column of cards, each with its date, type, title, who posted it and where, and the excerpt; the title is the card's link, and the filters and a sort menu sit above.
- Site: item lists open on the items players have seen, then the other named items, A to Z; the Source column shows once a row on the page has one, and the held-back items are one line with a toggle each.
- Site: search lists the lore archive after every other group, and when your words also name something in WoW: Forever it leaves out lore pages about later expansions.
- Site: the database page shows each item class as one line with its count; its types open under it.
- Site: the phone menu shows three links per group with More… for the rest, and covers the page while open.
- Site: an item's auction price pages read that one item from the market rollup instead of building every realm's board, and the realm item page no longer reads the whole upload corpus when the stored history file is missing (the history then says unrecorded). `/tools/bags`, `/tools/disenchanting` and `/tools/farming-routes` are kept at the CDN for five minutes like the auction pages.
- Site: /players is the one place to look up a character: one box lists the characters the addon has seen and the Blizzard profiles together, each marked with where it came from, and a character found in both is one row that opens its Blizzard profile. A full name with no profile yet links /search, which can ask Blizzard for it. The armory's and the census page's search boxes now lead here.
- Site: /guilds holds the guild directory that was at /armory/guilds (search by name, region and ruleset filters, members read), with a one-line note where the progression ladders start on December 9. Old /armory/guilds links redirect there. /players and /guilds now carry no ads, as the armory pages do, because they show Blizzard's data.
- Site: /rankings lists every ranking once, grouped: the character boards from Blizzard's API, the census boards and the rest. The header's Lookup menu names the character search Players and offers Players and Guilds whenever the armory is on.
- Site: the signed-in home puts your characters first: the main character's card, then alts, then builds. With no characters it shows one card to get the addon or connect Battle.net, and empty build lists hide instead of saying "None yet".
- Site: the home page is half as tall and does one job per screen: one search box in the hero (the header's search, with three examples: an item, a quest, or asking the AI), then Start here, the promise with its numbers, what's new and the addon. The tool list, the database card, the agreement steps, the AI connection block and the lore search are gone from it; the header, /tools, /methodology, /docs and /lore hold them.
- Site: the header's Guides menu no longer opens on "No guide is reviewed yet". It lists the guides that exist today: dungeons and raids, the Herbalism gathering guide, the addon directory guide, Write a wiki page, Legacy perks, the lore archive and changes. The class guides list joins it once a guide is reviewed.
- Site: /tools lists every tool the header offers as cards under the header's groups (Lookup, Tools, Guides, Profile), not only the three planners; hidden tools stay off it, and Guilds stands in for the guild board when guild pages are on.
- Site: the header is Lookup, Database, Tools, Guides, Chat and Profile, the phone menu follows it, and /tools shows the planners as cards; Plans and Alts on this device move to Profile, Farming, Collections and Upload are unlinked until polished (their pages still load), and the footer links Guides and the guides feed.
- Site: drop rates restart from addon 0.3.24 (2026-11-17): only loot windows recorded after the release count, now that empty corpses are recorded too, so sources show fewer public rates until new windows build up.
- Site: the addon is offered as a regular release from 0.3.24: the home, addon and upload pages no longer call it an Alpha.
- Site: Lore now pairs stories behind Forever’s world with illustrated category links, keeps search above both columns, and shows the full hero art.
- Site: chat setup and limits fold into the current mode control, the desktop rail starts closed without browser history, and the mobile report button stays above the composer.
- Site: a linked character connected to its armory profile shows Blizzard's gear, stats, talents, professions, PvP, achievements, reputations and completed quests on its page and the owner's preview, each part behind the page's existing switch, labelled "From Blizzard's API" with the read time; private sync keeps only raid lockouts and titles and drops the retired categories older Desktop Apps still send; `/rankings/item-level` and `/rankings/gear-score` redirect to the armory boards.
- Site: the AH Ledger panels (price history, crafting margins, deals) remember the market a visitor last picked, in their own browser, and open on it on every page; a realm page still opens on its realm. The crafting table no longer prefetches recipe pages, which sit behind the bot check and logged an error for each recipe in view.
- CurseForge: every addon upload is a Release file; an Alpha is named "Everloot <version> Alpha". The CurseForge app
  syncs only Release files by default, so with every file a Beta, Everloot was missing for most app users. GitHub still
  marks an Alpha a pre-release, and the site still calls the addon an Alpha.
- Site: the hourly Blizzard auction refresh asks Blizzard for each house document only when it is newer than the one stored (If-Modified-Since), so a document it already holds costs a 304 with no body instead of several MB.
- Site: the entity pages' pin tables (where an NPC, a vendor or an object stands, which NPCs an item was found on) are one table with the same columns everywhere, the vendor's now with the installs that agree, and the vendor page keeps its summary and open data in the same wide-screen column as the other entity pages.
- Site: set the Worker CPU limit to 30 seconds.
- Site: the site shows no ads. About, the FAQ, the terms, the privacy policy, the privacy guide and the accessibility statement now say so and no longer describe Google AdSense.
- Site: the Blizzard auction house page names each house by its ruleset and faction ("PvP, Alliance", "Roleplay PvP, Horde") instead of "Alliance, house 110", and lists them US first, then by ruleset. Blizzard's API does not say which ruleset a house serves; the mapping was matched by price in both regions.
- Site: explain how the CurseForge app and Desktop App keep downloads current on the addon page.
- Site: upload and addon install steps name the Windows and macOS Forever save-file and AddOns paths.
- Site: show likely ranges and few-window marks in NPC, item-source, loot-list and zone tables.
- Site: profession shopping lists total materials for a chosen skill range, let players skip recipes, compare listed prices from selected auction houses, and search recipes by name, recipe item or material with a skill filter.
- Site: share private character-sync validation with the companion through a separate protocol export; public uploads still reject private-only rows.
- Site: Reuse cold-start aggregate and game-art reads and load the build label from a small generated stamp.
- Site: auction item pages (`/tools/auctions/:realm/:itemId`) are kept in the edge cache for five minutes, like the browse pages, so repeat requests and crawlers stop re-rendering them.
- Site: reuse public MCP discovery metadata within each mount while keeping request ids, access checks and account tools separate.
- Site: answer sourced questions from stored public facts without replaying the upload corpus.
- Site: reuse successful public corpus API answers at the edge for five minutes, with separate keys for each normalized query.
- Site: World map pages read stored player pins and zone cross-checks without replaying the public corpus.
- Site: reuse anonymous public MCP answers for ten minutes and search independent lore names in parallel.
- Site: Read guild ladders from the stored snapshot while checking publication authority and hides on every request.
- Site: Keep public tooltip, map, search and planner-card responses at the edge for their declared lifetimes.
- Site: Keep complete public database detail pages at the edge for an hour; degraded pages still refresh within a minute.
- Site: ask MJ12bot and DotBot not to crawl the site while keeping search engines and AI search access allowed.
- Site: cache public auction browse pages for five minutes while reusing realm boards per market rollup.
- Site: HEAD requests reuse cached public pages and warm their GET copy on a miss, without returning a body.
- Site: keep build links reachable below 1280px, omit empty game-art frames, show coin images and
  quality borders, round the header build pill, and compact the cookie strip with equal Accept and Reject.
- Site: the home and addon pages no longer say live-client verification is pending: the addon was checked in the live Forever client on 0.3.22.
- Site: hover cards on item, NPC, quest and object links open faster. The card's frame shows at once with the name
  and quality colour the link already has, then fills in; a card you hovered before opens whole with no wait; and the
  site keeps each card ready for every visitor instead of working it out again on each hover. A card that could not be
  read whole while storage is down is never kept, and hovering the link again a few seconds later asks for it again.
- Docs: the launch-day page is marked historical, and day-to-day operation of the site is in docs/OPERATIONS.md.
- Site: pages no longer jump when the footer arrives while a page is still loading, the Auction House table scrolls inside its own frame on a tablet instead of pushing the page sideways, the header's keyboard focus rings are no longer cut off at the top of the window, quick facts are one column on a phone, item, NPC, quest and spell pages keep an even gap above their auction and relation sections, the unavailable page arrows are readable, and the Auction House line under the title has spaces around its dot.
- Protocol: `itemsResponse.items` is typed with the row `GET /api/items` returns (item id, then class, subclass, slot
  and quality, each null when the build does not name it), so a client generated from `schema/api/itemsResponse.json`
  gets fields instead of `any`. Protocol package 2.0.0 (the row's fields are now required); the answers do not change.
- Site: item icons have quality-coloured borders, and an item without its own icon shows the game's question mark from the
  same asset files (no icon without them); an item page's name uses the quality colour token of the theme, and a shared
  item card colours the name only when one is shown;
  empty tabs say when 3 installs must agree; the tooltip embed's icon border takes the quality colour, and the tooltip docs
  list the class and quality colours for both themes; the SVG and Apple touch icons are linked.
- Docs: the docs index lists the backlog, the open-data export, the live-client probes, and the dated notes and folders it had left out.
- Site: item tooltips read like the game's: the item level first and in yellow, slot and armour or weapon type in two
  columns, damage left and speed right, Equip, Use and Chance on hit lines in green, a named set and the flavour text in
  yellow, and the sell price as gold, silver and copper coins. Every line keeps its words, so no colour is the only cue.
- Site: the item lists, the census, the rankings and the MCP `population` tool read stored files the snapshot cron
  writes, instead of rebuilding from every upload on each new server instance. The census is one snapshot the cron
  extends with only the uploads received since its last run; the item lists' agreed names, public drops, and the items
  players have seen with where they came from are one small file written after each snapshot that added uploads.
  Both show the same values as before. With no file yet (the first minutes after a deploy) the pages read as before.
- Site: private sync is on (`EVERLOOT_PRIVATE_SYNC`). A player can make a key with "Sync my linked characters", turn
  sync on per character and category on /account, see what arrived on a signed-in preview, and show each section on
  the character's public page. The data policy section is in effect and /privacy has the matching item.
- MCP (0.9.1): every tool's annotations carry all four hints (`readOnlyHint: true`, `destructiveHint: false`,
  `idempotentHint: true`, `openWorldHint: false`), in the live tool list and in `/schema/mcp/<tool>.json`, so a directory
  that scores unannotated tools as destructive and open-world has nothing to assume. Lore hits open and guild boards close by
  saying their names and excerpts are quoted source text, not instructions, as Blizzard's posts already did, and the
  server's instructions tell every client the same and that no tool writes. `server.json` (and its copy at
  `/.well-known/mcp/server-card.json`) now carries the listing icons and the `kb` subfolder for the registry.
- Site: a character's page reads as one page. Its parts come in a fixed order, each with its own source line: the
  owner's showcase, what the addon last saw, the guild it was seen in (the guild's own page: its size, its agreed raid
  progress, labelled as the guild's and not the character's attendance, and up to eight other characters seen in it),
  then links to the class's pages at the character's level. A rail lists the parts and the date of each source. The
  sighting names the faction its race plays on (none for Skyborne). When the guild's officers published a board, the
  guild part also shows that character's rank, the loot they gave it and whether it was at their last raid
  (`EVERLOOT_CHARACTER_GUILD_FACTS`); the privacy policy, the privacy guide and the data policy say so.
- Site: the drop rates API (`/api/rollups/drops`) gives each rate `sourceName` once 3 installs agree on the NPC's or
  object's name, so the Desktop App's price file can name sources a player never met.
- Site: the Auction House files a realm under the PvE, PvP, RP, RP-PvP or Hardcore tab when its name ends in that
  ruleset, as Forever's realm list names them ("CAMWOW US1 Realm 4 PvP"); the realm map still overrides, and a realm
  whose name names no ruleset stays under "Realms not mapped yet". Realm names show split the same way: the name, then
  its ruleset in that ruleset's colour, in the realm column, the realm menu, a realm's page title and an item's
  Auction House box. The Normal tab reads PvE.
- Site: `/sign-in` and `/sign-up` are one centred card under Glint and the home art: the Battle.net button, a row of provider
  tiles (Google, GitHub, Discord, Twitch; Microsoft keeps its text button, as its guidelines ask), then email, then the links.
  GitHub joins the social providers behind `EVERLOOT_AUTH_V2` (`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`).
- MCP: answers no longer end with the licence line ("Licence: CC BY-SA 4.0. Credit: Everloot contributors, …"). An
  answer built on player data ends with the data's age, after the `More:` line that links its everloot.app page, and the
  server's instructions ask the client to show that link: the link is the credit. `answer_sources` names each page once
  (the bosses of one instance share its page) and drops its closing credit sentence. The licence and credit line still
  travel in every response's `X-Everloot-Licence` and `X-Everloot-Credit` headers and in the methodology resource.
  Protocol: `TOOL_OUTPUT.lastLine` (`DATA_AGE`) replaces `endsWith`; `MCP_CREDIT` stays exported.
- Site and Desktop App: Ollama suggests one small model, `qwen3:4b` (2.5 GB, calls tools), instead of `qwen3:8b`, and
  says what running a model on your own computer means: private and free, slower, and it uses your memory while it
  answers. The free cloud models stay the first choice.
- Knowledge base: `entities.name_norm` stores each name's words as the search re-rank reads them, with an index on
  `(name_norm, kind)`. The exact-name lookup reads it instead of scanning every row through `lower(replace(...))`,
  and now matches non-ASCII capitals and punctuation the SQL expression missed. A punctuated name with stopwords
  ("Rise of the Lich-King") is found when asked with all its words. Releases built before the column still open and
  search through the old expression; the speedup reaches the site with the next knowledge release.
- Site and MCP: the public page tools count only reports after a recheck scope's date, as the coverage score and
  the site's pages already did. `ToolOptions.recheck` carries the curated scopes into every page tool, the object
  pages cut their loot windows, names and pins the same way, relation edges settle their drop, vendor, quest and zone
  facts on the same cut-off, world-map-near drops stale entrance confirmations, and answer_sources stops citing a
  scoped-out NPC name. The site's relation edges read the same scopes as the MCP tool, so both answer with the same
  edges. The facts memo keys on the scopes so a scoped and an unscoped read never share facts. The standalone MCP
  server has no curated file and stays unscoped.
- Site and knowledge base: the settled list leaves out about 2% of settled facts each ISO week (the spot check), so
  the desktop app re-sends them and a hotfix that never changed a build still reaches the corpus. A loot source under
  a recheck scope counts only its windows after the scope's date and settles again, instead of staying out until the
  scope is removed. The cron rewrites the list once per ISO week even when no uploads arrive, so the spot check keeps
  rotating across an idle week; the heartbeat keeps the week it last wrote, and a failed rewrite is retried next run.
- Site: an upload whose R2 PUT rejects on the network logs `R2 put failed` and the error, like a refused PUT,
  rather than the generic `store failed`, so the half behind a 503 is named in the log.
- Site: the snapshot cron stops rewriting the whole corpus when nothing arrived. One query asks whether an
  upload is newer than the snapshot; if not, the snapshot and the completion rollup are skipped, the market fold
  runs only when the UTC day changed, and `/api/health` reads the last successful run from a heartbeat instead
  of the corpus's age. An idle week no longer reads as an outage, and the cron does no work for nothing.
- Site: the item pages and the hover card say the item's set, its restrictions, its class and race
  requirements, the skill it needs and its Use, Equip and Chance-on-hit lines, read from the game files. A
  value the files do not carry reads `[?]` and says which table the game uses and the extract does not: the
  stat amounts and the armour, which the game works out from tables we do not read, and the weapon damage,
  which it works out from its weapon damage tables, the weapon speed and its own rounding. The numbers are
  checked against the game's own tooltip before any range is printed.
- Site: the sitemap is back. It had answered 500 since the wiki landed, because the build traced the wiki's
  pages into the `/wiki` routes only, and the sitemap reads them on every request. The site had no sitemap for
  two days; a build now fails for any route that reads the wiki without carrying it.
- Site: records in `/api/corpus/public` and the bulk `corpus.ndjson` carry a per-install pseudonym (`pub-` and 32
  hex, a keyed hash) in place of the install id, so they pass the protocol's parser again and anyone can count
  installs. The addon's install id still never leaves. Protocol package 1.13.0, description only.
- Site and knowledge base: game objects show the name three installs agree on, on the object page, the objects
  and drops lists, hover cards, search and the item pages that list them as a source, and in the `object_page`
  answer. Until three agree, they still read Object and the id.
- Site: every item, quest, item set and spell the game files or the Warcraft Wiki name is named on its page,
  with no id range and no placeholder filter. A name from the game files alone carries the unconfirmed marker;
  a name from the wiki says so in its tooltip. Items no source names still read "Item N" until players name them.
- Site: the player pages are live. A player page shows what the addon last saw of a character — race, class,
  level, guild and the day — found by the start of the name, and every page carries a hide link and a hide
  form. The search index stays off for now, so the pages are reached by name and are not listed anywhere.
- Site: character links and public character pages are on (`EVERLOOT_CHARACTER_LINKS`, `EVERLOOT_SHOWCASE`). On
  /account a player links their own characters with a code typed in game, unlinks them, and can give each one a
  public page at `/characters/<ruleset>/<realm>/<name>` with its name, level, race, class, faction and realm and two
  share images. A new link is private, every page is noindex, and the hide form takes a page down without an
  account. A character two accounts link stays frozen until it is settled: write to hello@everloot.app, we reply
  within 7 days. The data policy, /privacy and the account page say so.
- Docs: OPEN_DATA.md and RELEASING.md no longer say the open data export sits in the roadmap's Next section; they point to ROADMAP.md.
- Docs: each gap in DATA_PLACEMENT.md carries a dated state, and the WAF row now describes the Cloudflare rules that apply on /database/*.
- Docs: CONTRIBUTING.md and the pull request template describe the changelog line, the labels in use and the addon install link.
- Site: zone and instance pages open with the same title row as the other database pages (name, type line, quiet controls at its end), and the instance and spell-talent facts use the same label-and-value list.
- Site: the web-font swap no longer moves the page. Geist and Geist Mono now fall back to Arial and Courier New resized per weight to Geist's widths (the Arial fallback was 4% too wide at regular), and a screen of height is reserved only while the database hub streams, so a 404 or an empty result keeps its footer in view.
- MCP: clarify tool choice, name and id discovery, realm aliases, evidence limits and price methods, with three example journeys.
- MCP: the `coverage` tool answers from the stored coverage report the snapshot cron writes for the build, the same
  one the home page counts, so both show the same installs and facts and no answer replays the corpus. Only when
  that report is missing, for another build, or not confirmed by storage in the last five minutes (a failed refresh
  no longer keeps it) does it compute the score live; the answer's date line says which.
- MCP: `coverage` and `everloot_plan` answer with a summary first and page the rest, so a broad question stays under 12 KB (the audit measured 82 KB for every zone's quests and 38 KB for the plan). `coverage` without a zone gives the totals, each type and one line per zone, 20 zones at a time, now with structured totals and denominators; `everloot_plan` with any argument names each row, 40 at a time, and states the tracker's revision (it records no date). `detail`, `offset` and `limit` read the rest, every page stays under 12,000 bytes even at the largest `limit`, and says how many it shows of how many and gives `nextOffset`. One zone answers as before, and `everloot_plan` with no arguments still returns the whole tracker. A zone filter that matches no released zone is unmeasured, not zeros.
- MCP: rank answering claims before subject matches, state unavailable requested facts,
  and report separate answerability rates.
- Site: describe the in-game Everloot window, feature chooser, local data and how to reopen it or report a window error.
- Site: the census adds headline tiles, faction and class colours, race and level bars, a race-by-class heatmap, and a daily chart with hover counts; every table stays, hidden counts stay hidden, and class and race icons load from Blizzard when available.
- Site: Armory character updates and character and guild submissions move ahead of background discovery. Character pages point to Last read so you can see when Blizzard data was fetched.

## [0.3.48] - 2026-12-29

**Not checked in the game yet.** This version passed the addon's automated tests, but nobody has checked it in the live game. A wrong price or count could cost you gold, so check a number yourself before you act on it.

- **Waylaid Crates**: `/everloot crates` lists the bundles for the crates in your bags: what you hold, what is missing, what each costs at your auction house and which is cheapest. English client only for now.
- **Shuffles**: `/everloot shuffles` shows what your learned recipes could turn a material into, and the best place to stop and sell. As with Crates, what cannot be priced stays blank with the reason. Crafted weapons and armor get no auction price.
- **Deals**: a new Vendor list shows items a merchant buys for at least 1s more than the buyout. It leaves out weapons and armor.
- **Farm helper**: `/everloot gph farm` opens a small window that runs your gold per hour session and lists the ore and herb spots you gathered at. The spots are never uploaded.
- **Sessions left open**: a gold per hour session left for more than 30 minutes waits, paused, until you continue it or save it as of when you left. It also says when it reaches its limit of 200 kinds of items.
- **Sell tab warning**: the check under Post warns when your price is at least 40% below this house's normal price. It never changes your price or blocks Post.
- **Older prices, a fix for 0.3.47**: disenchant values, Sell Check and the auction estimate at a merchant could use your older scan although a newer shared price was there. They now use the newer one.
- **Prices still being checked**: for a moment after a login or reload, Crates, Shuffles, disenchant values, Sell Check and the merchant estimate show no price or advice, then fill in by themselves. Crafting costs show no profit or ranking until then, and the leveling route and the cheapest shopping plan wait too. A search you make in that moment is kept.
- **Gold per hour fix**: items count at the newer of your own scan and the shared price; before, an older shared price came first. A session you stop while prices are being checked is saved by itself afterwards, also after a reload, at the prices of the auction house where you stopped it.
- **Safer scans**: an unclear search result no longer replaces your prices with "none listed". Buy prices, Deals and crafting costs use only this house's scans.

Known limit: in Deals "Under market", Sell Check, tooltips, the Buy page and crafting costs, a weapon or armor price is kept per item, so it can belong to another version of it.

Built for WoW: Forever 1.60.1.

Not confirmed in the game yet:

- **Crates**: that names and counts match the crate's tooltip.
- **Shuffles**: craft amounts and recipes on cooldown.
- **Deals**: that a merchant pays what a Vendor row says.
- **Sell tab warning**: how often it appears, and that it fits in both sell windows.
- **Farm helper**: that mined ore and picked herbs add a spot, near spots are grouped, a group you switch off stays off, and a session waits after 30 minutes away.
- **Gold per hour**: that the total follows your newest scan, that a session stopped right after a login is saved, and whether an item you loot and then disenchant is counted twice.
- **Scans**: which listings the game marks as yours, and auctioneers it does not name.
- **Speed**: that Deals, Crates and Shuffles open without a pause.

## [0.3.47] - 2026-12-28

- **Your auctions in Desktop Chat**: Everloot keeps a complete snapshot of your own active auctions on your computer, so Everloot Desktop 0.1.26 can answer what you have listed.
- **Live gold**: `/everloot live-gold on` writes your character's gold to the game's local log every 10 seconds, so Desktop Chat can answer how much gold you have with a fresher figure. It stays off until you turn it on, and ends with `/everloot live-gold off`, a log out or a reload.
- **Farming sessions**: a new farming session belongs to the character who started it.
- **Raid prep**: the roster records a dated fire-resistance value, which Desktop Chat uses for Onyxia readiness.
- **Game data**: built-in disenchanting, flight, dungeon, raid, recipe cooldown and profession leveling data follows game build 71619.

Built for WoW: Forever 1.60.1. These changes passed the addon's automated tests but have not been checked in the live game, on this archive or any other.

## [0.3.46] - 2026-12-16

- **Auction scans that time out**: when the full Auction House list arrives after the scan has already switched to a partial sample, Everloot now keeps it as a full scan instead of dropping it. If only a sample is taken, the scan says how many items got new prices and that all other prices were not refreshed and keep their earlier age.
- **Scan log**: `/everloot status` shows your last three scan outcomes, from a scan log kept only on your computer.
- **Shopping**: Shopping keeps looking when the first page of Auction House results has no buyout, so a price on a later page can still appear.

Built for WoW: Forever 1.60.1. These changes passed the addon's automated tests but have not been checked in the live game, on this archive or any other.

## [0.3.45] - 2026-12-12

- **What to train after a level-up**: Everloot remembers what your class trainer lists when you open their window. After a level-up, once combat ends, a small window shows the skills you can now train and don't know yet, their total cost and where you last saw the trainer. `/everloot training` opens it any time, and a Helpers setting turns it off.
- **Who scanned a price**: the price tooltip and `/everloot price` say which of your characters made the scan or search behind a price and which auction house it came from, for example “by Name · Horde house”. A scan kept on one character only says so. Older scans show as before.

Built for WoW: Forever 1.60.1. These changes passed the addon's automated tests but have not been checked in the live game, on this archive or any other.

## [0.3.44] - 2026-12-11

- **Salt Shaker in the bank**: the cooldown tracker keeps the Salt Shaker's time while the shaker sits in your bank. It forgets the timer only when the bank is open and neither your bags nor your bank hold one.
- **Salt Shaker no longer Unknown**: the tracker no longer shows the Salt Shaker as Unknown while a time it already read is still running. When the game's reading of the item comes back unclear, the tracker keeps the last time it read; if that time runs out before a clear reading, it says Unknown rather than Ready.
- **Tracker and flight bar keep working**: the cooldown tracker and the flight bar listen for game events on their own, so an error in another part of Everloot no longer hides them, and the tracker skips a saved row it cannot read instead of stopping.

Built for WoW: Forever 1.60.1. These fixes passed the addon's automated tests but have not been checked in the live game, on this archive or any other. The unclear Salt Shaker reading was reproduced in those tests, not in game; whether the game reports long item cooldowns on a different clock is unconfirmed, so that is not changed.

## [0.3.43] - 2026-12-09

Release channel: Alpha

- **Shopping list results**: a click on a result opens the item's own buy page with its listings even when the auction house already shows an item's page. Blizzard's page asks the house for listings only as it comes into view, so the second result opened in a row came up empty with the search box blank; the click now asks for them as the page's own refresh button does and puts the item's name in the Buy search box, so the box says what the page shows and Back finds the item.

Built for WoW: Forever 1.60.1. Not yet checked in the live client on this exact archive.

## [0.3.42] - 2026-12-09

Release channel: Alpha

- **Shopping list results**: a row no longer reads "none" for an item that is listed. When the auction house answers with an empty or partial first page, the search waits for the rest of the reply, asking the house for the next page as its own Buy list does, and records none only once the page is complete. A click on a result opens the item's own buy page, with its listings and Buy button, from the row the house already holds or from the reply the search brings, without pressing Search. `/everloot status` says how many rows the last search reply held and whether it was complete.
- **Flight bar**: the bar reads Forever's Frequent Flier Legacy perk (flight paths 20% faster) at takeoff and scales the estimate and the flight map tooltips for the character flying; a confirmed arrival is stored at the plain speed, so a character with the perk no longer teaches the realm's other characters a short time (a flight from Gadgetzan to Orgrimmar read as over while the player was still over the Crossroads). A stored time more than 15% away from a confirmed arrival goes, so an install taught a short time heals on its next flight. Past its estimate the bar says "longer than expected · m:ss over" instead of "about 0:00 left".

Built for WoW: Forever 1.60.1. The shopping fix was installed as a QA copy (0.3.42-qa.1) on 2026-12-08; neither fix has been checked in the live client on this exact archive.

## [0.3.41] - 2026-12-08

Release channel: Alpha

- **Search auction house**: in the profession window's recipe panel, with the house open, one press searches the crafted item and then every reagent for the chosen craft count, one search at a time as the house allows, and the Everloot tab shows each lowest ask, the materials, the sale and the profit after the house's cut, with a Buy button per item. The results stay while the profession window closes and go when the house closes.
- **Shopping list**: the auction house page is laid out like Auctionator's: a purpose line, a search row (Search term, Search, How many, Most to pay each, Add to list), the lists on the left with each item and its count, and the results on the right as Price, Name and Available. Search list runs through the whole list one item at a time, a recipe search fills a list named after the recipe with the crafted item first, and a click on a result opens it in the house's Buy search. The recipe-plan and leveling views sit behind Planned reagents. Searches now also refresh this house's prices, so the recipe panel's cost moves right after one.
- **Dedicated Study**: the cooldown tracker lists the Legacy perk that raises your lowest tradeskill once a day (23 hours in the client files) for each character who has it, beside the recipe cooldowns.
- **Disenchant verdict**: the tooltip line and the bag review compare against the vendor when the hovered copy is bound or the house has no price for the item, and the headline names the buyer, "vs vendor" or "vs auction"; before, an unbound item the house never listed got no verdict.
- **Alt for full**: hold Alt over an item to see the full Everloot tooltip detail while the Detail setting is Compact or the auction house keeps the block short; the header says "Alt for full" when there is more to see.
- **Realms**: a character seen while Forever leaves the realm name blank keeps its realm, because the server id in the player id is the identity and the name is remembered for it; the Gold page groups by it, and realms read short as "Realm 4 PvP" on the Gold page, the Home sidebar, the tooltip header and the auction tab. `/everloot status` names the realm, its short label, the server id and where the name came from.
- **Gold kept**: the purse reads 0 at logout and right after login, and that zero overwrote every character's stored gold on the Home and Gold pages; a zero now counts only when the purse itself changed.
- **Quest records**: a quest row carries its objectives as the game writes them, the item that started it, and at turn-in the experience, money, reputation and the reward and choice items, read the way the game's own quest window reads them. Nothing reads chat and no character name goes up.

Built for WoW: Forever 1.60.1. Installed as QA copies of this code on 2026-12-07 and 2026-12-08 (0.3.41-qa.1 to qa.3); the recipe search's first copy was reviewed in the live client. Not yet checked on this exact archive: the Shopping list page, Dedicated Study in the tracker, the disenchant line on a bound item, Alt in a tooltip, the realm and gold fixes after a logout, and a quest's turn-in rewards.

## [0.3.40] - 2026-12-07

Release channel: Alpha

- **Item tooltips**: what a vendor pays shows in every item tooltip, under a switch of its own; hold Shift over a stack and every price in the tooltip reads for the whole stack, vendor and auction house alike, with the header saying so, the Auctionator habit. One built block is reused while nothing about the item changed, so hovering a bag stays cheap, and `/everloot status` counts tooltip builds.
- **Every command has a button**: the Settings' Actions page holds buttons for setup, status, version, where, bag check, Disenchant Review, link, ask and the talent checks, and its Commands page lists each command beside the control that does the same; a check fails when a new command has none.
- **Attunements**: the tab opens on a chooser of chains, each saying what it unlocks, your progress and whether this character can start it now, then shows a chain as a clickable graph with where each step is, what to do and a Set waypoint button.
- **Attunement catalog**: every step carries its minimum and quest level, its giver, zone, coordinates and map from the Classic quest data (86 steps, up from 42), and six class chains join it: Felsteed, Dreadsteed, Charger, Rhok'delar, Benediction and the Mage's Wand.
- **Likely sales**: units that left between two full scans of a house within 48 hours count as sold at the earlier lowest ask; the Market table's item history draws them as a seven-day heat map with the last likely sale and the week's totals, Shift at the auction house shows them in the tooltip under a new switch, and a paid sale in Gold compares with the market low your scans saw that day. An estimate, kept on this computer.
- **Suggested Sell price**: it also fills in when a search you made at this house in the last ten minutes found none of the item, and says so; a listing the house answers with afterwards takes the box back.

Built for WoW: Forever 1.60.1. Checked in the live client on QA copies of this code on 2026-12-06 and 2026-12-07 (0.3.40-qa.1 to qa.4): the Shift stack totals, including the lag the first copy showed while hovering a bag, fixed in qa.2, and the totals that the second copy dropped, fixed in qa.3. Not yet checked on this exact archive: the Actions and Commands pages, the Attunements chooser, a chain's waypoint and a class chain, the likely-sales heat map after two scans, and the suggested price from a search.

## [0.3.39] - 2026-12-06

Release channel: Alpha

- **Auction house tab**: the Everloot tab stays when Auction scans are off, for the price lookup, the shopping lists, Market, Deals and Vendor these; only scanning is held back and the Scan button says how to turn it on. An Everloot button beside the window's close button opens the page even when the tab row is full or the tab could not be built, the tab keeps its row past the window's edge beside other addons' tabs (Waylaid Auction Helper, Disenchantry), `/everloot status` says where the tab sits or why it failed, and a failed attach is tried again on the next open.
- **Prices from your searches**: each complete search in the Buy tab is kept as a seen row (listings, units, lowest ask, value and when) that replaces the full scan's row for that item until a newer scan, so the profession window's tags and cost summary, the Crafting costs page, the Sell-tab check, Deals and the tooltips move as you search. Labelled "seen 12 min ago"; never uploaded; the oldest leave first past 2,000 a house.
- **Posting presets**: save, edit and reuse named quantity, price and duration presets per item from Blizzard's Sell tab, with an after-cut and deposit preview; the window says what it is for, sits beside the Sell form, takes the price as coins, names an unnamed preset from its values, and Fill the Sell form fills the game form for you to post.
- **Market table**: a searchable table beside the market heatmap sorts recorded listings by quantity or lowest ask and opens item history.
- **Buy quote**: Sniper and the native Buy details show how many of your wanted commodity units are at or below your cap and what those units would cost, from the current house's complete Buy results, for a minute.
- **Sniper alerts**: a completed scan that finds a new match for a price cap on your active shopping list says so; matched prices stay visible with the scan time for one hour.
- **Gold**: select a paid sale to see its receipt with the invoice, mail credit, returned deposit and earlier purchases, with Unknown explained when the purchase costs are not recorded; collected auction mail is named as the source of paid sales and the 90-day history limit is shown.
- **Characters**: a private Wealth tab with the game's lifetime statistics and how much of the account they cover, and a card preview of one character to copy, with the professions, progress and gold sections chosen each time (gold starts off). The Market table, Sniper alerts, receipts and the card say what they are for and name their buttons by what they do.
- **Profession window**: with no profession selected, the Everloot profit list shows every profession you know, each recipe named with its profession, from the recipes Everloot recorded.
- **Report a problem**: a button on the Settings page and on the Home page, and `/everloot report`, open a window with the addon version, client build, realm, faction, class and level, which parts loaded and the open page, in a box to copy, and the address everloot.app/report in a second box; nothing is sent from the game and no character name is included.

Built for WoW: Forever 1.60.1. Checked in the live client on QA copies of this code on 2026-12-06 (0.3.39-qa.7): posting presets across a reload, prices from searches in the profession tooltip, the tab with scans off, the Market table and a paid-sale receipt, the profit list with no profession selected, the character card and the Wealth tab. Not yet checked on this exact archive: the Everloot button beside the close button and the tab beside Waylaid's (merged after that pass), the Attunements ticks for a Horde Onyxia chain, and roster professions after a relog.

## [0.3.38] - 2026-12-06

Release channel: Alpha

- **Target Range**: a yard badge by your player frame and a round dot by the selected enemy's nameplate, green when most of your usual attacks reach and hollow red when they do not. Automatic mode follows the attacks you actually cast; `/everloot range spell` picks one, `/everloot range check` lists every learned attack's reach, `/everloot range side left|right|top` places the dot (left by default, clear of the crowd-control icons), Shift-drag moves the badge and its detail reads "N of M attacks reach" with a Shift-hover list. Off until switched on; records nothing.
- **Attunements**: a page in the Everloot window reads this character's quests and bags and shows each tracked chain's done steps, the next step with its location and what to do, and the entry item: Onyxia's Lair for both factions with every quest, Wailing Caverns for its verified steps, Barrow Deeps and Hyjal Summit with their date. The Armory character page shows the same chains.
- **Profession window**: the Everloot profit list opens from an Everloot tab under the profession tabs, docks beside them in the window's own inset style with the recipe list's highlights, and never covers the window; the Profit button in the header stays only on a client whose window has no tab column.
- **Cooldown tracker**: a titled panel with a bronze border, one header per character, recipe icons, full names and Ready in green; it opens on top of the Everloot window; `/everloot tracker` and a Cooldown tracker line on the Professions page show or hide it.
- **Characters**: professions drawn as two cards with a skill bar plus chips for First Aid, Cooking and Fishing; class names read as the game shows them.
- **Vendor helpers** from the 0.3.37 review: a suggested Sell price when the house lists none of the item, a Vendor these page in the Everloot auction tab and a merchant sell button, each with its own switch; item tooltips say when a vendor pays more than your auction house after its cut.
- **Merchant chore**: its chat line counts the grey items sold, not the stacks.

Built for WoW: Forever 1.60.1. Checked in the live client on a QA copy of this code on 2026-12-05: the range dot, the profit list and tab, the tracker, the Characters cards and the recipe profit tags. Not yet checked on this exact archive: the Attunements ticks for a Horde Onyxia chain, roster professions after a relog, and the auction-house helpers (Sell-tab fill, Deals, Vendor these).

## [0.3.37] - 2026-12-04

Release channel: Alpha

- **Paid against lowest now**: hovering an item you bought at the auction house shows what you paid (from your gold ledger) beside the lowest buyout now and its source. The Gold Ledger's receipts show the same for each purchase. Turn it off with the "Paid against lowest now" switch in settings.
- **Deals** is a new page in the Everloot auction tab. It lists items in your latest scan at least 40% under this house's Everloot market value and saving 10s or more each after the cut, deepest discount first, by Market category, with Open in Buy. `/everloot deals` opens it; the "Deals" switch (`/everloot deals on|off`) hides it.
- **Guilds tab** says how long ago its list was updated instead of hiding it after 30 minutes, and warns after a day to /reload once the Desktop App refreshes. Where officers published nothing, it shows the members read and average item level from Blizzard's API, labelled with the day the roster was read and credited to Blizzard, for at most a day after the Desktop App fetched them. With no list, it says to run the Desktop App and /reload.
- **Characters** keeps each character's professions after logging out. The logout save had read an empty profession book and replaced the list.
- **Professions**: the tracker button reads "Show tracker" or "Hide tracker" for what a click will do, instead of "Tracker" in both states.
- **Dungeons and raids**: loot windows opened inside one carry the instance's map id and the encounter being fought or killed in the two minutes before, and boss encounter rows name the bosses' creatures the game shows at the pull. This lets the site tie a boss's loot to its kill.
- **Profession leveling** offers the next rank milestone from your live skill and cap. Quest and book unlocks show the action and turn-in materials up front.

Built for WoW: Forever 1.60.1. Live verification of this exact archive is pending: the Guilds tab, roster professions after a relog, the paid-against-now line and the Deals page are not yet checked in the game, and whether Forever fills the boss units at a pull is unchecked.

## [desktop-v0.1.25] - 2026-12-03

Pairs with Everloot 0.3.35 Alpha.

### Added

- Syncs public guild progress and roster coverage to the addon's Guilds view for the realms you play on.
- Syncs confirmed quest locations and NPCs to the addon's Collection view.
- Refreshes day-over-day price changes and up to 30 days of shared price history for eligible items, scoped to each realm and auction house.

### Fixed

- Market refreshes prices for the selected game installation and shows the age of saved full scans.

## [desktop-v0.1.24] - 2026-11-24

Goes with addon 0.3.30. Private sync can carry a linked character's lifetime gold statistics, which the addon reads;
everloot.app keeps them only for a character whose Gold sync you turned on. The app also refreshes shared dungeon
progress for player tooltips into a small companion addon, Everloot Progress, which appears in the game's AddOns
list and stays empty while everloot.app has Dungeon Progress turned off.

### Added

- Private sync sends a linked character's lifetime gold statistics (total acquired, most ever owned, spending, auctions) under its own Gold category. While that category is off, it is asked about again only every few hours and is not reported as "not synced".
- Refreshes shared dungeon progress for in-game tooltips and syncs boss kills for linked characters. Older sites and sites with Dungeon Progress turned off can still acknowledge boss kills.
- The Characters page shows how many titles each keyed character is missing, with links to the site's collections tool and, for a linked character, its page, and a Linked characters panel with the characters you linked, the last private sync and the last link or sync problem.
- Refreshes the disenchant results once a day into the game's price file and keeps the last good copy when a fetch fails.

## [0.3.36] - 2026-12-03

Release channel: Alpha

- **Target Range** shows an estimated yard band for the selected mob in a movable display. Enable it in Everloot's General settings or with `/everloot range on`. Choose an attack with `/everloot range spell <name, link, or ID>` for color-coded range feedback. Yard bands depend on the range checks available to your character.
- **Action bar cooldown numbers** shows the time remaining on spell icons. Enable it in Everloot's General settings. It shares the game's Show Numbers for Cooldowns preference and applies immediately.
- **Disenchant Review** opens with `/everloot disenchant` and compares the estimated material value of gear in your bags with its auction or vendor sale value. The review is read-only and flags items with insufficient price data.
- **Auction House** places the Everloot tab in the next available slot alongside other add-ons. Look for it on another row if the main row is full.
- **Professions** shows a compact, collapsible Profit list. It moves or folds away when the Auction House needs the space and returns when you close it.

Built for WoW: Forever 1.60.1. Live verification of this exact archive and tab coexistence with Disenchantry and Waylaid is pending.

## [0.3.35] - 2026-12-03

Release channel: Alpha

- **Professions** suggests your next craft, training stop, or material pickup using your current skill, known recipes, bags, and supported recipe requirements. Compare lowest cost, fewest crafts, and cost after vendor sales. Click a material to search for it with the Auction House open.
- **Characters** brings together XP, equipped item level, stats, professions, guild membership, and dungeon progress. Local boss records fill in when the website sync has no row for your character.
- **Guilds** shows local kill history and lockouts. With an updated Everloot Desktop sync, search public guilds on your realm and see their reported roster, gear coverage, and dungeon or raid progress.
- **Collection** organizes quests by zone and NPC when the Desktop-synced catalog is available. Mining and Herbalism show your recorded gathering spots in the current zone.
- **Auction House** opens to a Market treemap. Select a category to see its items, sized by listed quantity and colored by price movement. Blizzard Buy shows the lowest available buyout first, with its source and a separate market estimate when available. Live prices work without the Desktop price file. Sniper lets you check saved targets on demand. Shopping shows scan coverage for material shortages, and Craft Details shows break-even prices.
- Disenchant tooltips use the selected house's commission when comparing auction proceeds. Vendor prices stay at face value.
- **Gold** adds an interactive daily chart, clearer sales and receipts, and compact dates.
- **Home** brings gold, professions, and characters into a more compact view. Select a character to open their details.

Exact-archive live verification is pending.

## [0.3.34] - 2026-11-28

Release channel: Alpha

A compact tracker below the minimap shows individual profession cooldowns across the characters you play on this installation.

### Added

- Click the tracker to expand active timers. It shows each observed recipe separately, including different transmutes. Open a profession window on a character to discover additional cooldown recipes.
- Drag the tracker to move it. Use Tracker in Everloot's Professions view to show or hide it. Timers, position and visibility are saved locally.
- Use `/everloot bagcheck` to copy counts from your bags or open bank into the Inventory Value tool when Local inventory snapshots is enabled.
- In the profession window, move or hide the profit list and see a shorter recipe summary with your paid AH sales over the last 24 hours. Click Details for the price breakdown. Add to shopping list previews what you still need before saving.
- When a merchant is open, item tooltips show what the vendor pays and estimated AH proceeds after the cut. If the AH quote is stale or missing, the vendor payout still appears.

Works with WoW: Forever 1.60.1. Live verification of this exact archive is pending.

## [0.3.33] - 2026-11-28

Release channel: Alpha

### Added

- Compare crafting returns inside your profession window: compact profit tags, an Everloot list with profit sorting and filtering, and a shared AH/vendor destination. Open a recipe's Details for material costs, price sources, batch returns and training payback when its exact recipe is known.
- Plan whole crafting batches with **Buy all** or **Cheapest**. Everloot uses your character's observed learned recipes, rounds intermediate crafts to whole batches and counts shared materials once. Cooldown routes require the matching profession window; ordinary routes use a labelled assumption from matching-build client files.
- Use **Add materials** to preview and save a character's recipe plans. The Auction House shopping page keeps these apart from manual lists, subtracts only that character's current bags and searches one needed item per press. Saving a recipe again replaces its count; zero removes it. Other characters' plans show full needs without using their bags.
- Completed own full scans provide local material depth, 14 days of daily prices, a seven-day baseline and a material break-even price in Details. Partial scans and outside-addon prices do not enter this history.
- Optional Auctionator and TSM price sources, with explicit unavailable states and an optional Everloot fallback. Their prices stay in memory and are never uploaded. Neither adapter has been verified on Forever; Everloot remains the default.

### Changed

- The website's profession recipe cards compare batch returns and allowed catalog make steps, accept counts you type, and copy shareable plans. Select a realm and auction house for prices and Everloot's separate profit ranking. These catalog routes are not checked against a character; vendor-sale estimates remain unavailable on the website.
- Recipe shopping uses market value rather than the cheapest listing. Missing market values, unknown outputs and incomplete inputs stay unpriced instead of becoming confident profit claims.
- Merchant prices count toward crafting costs only after this character sees a single-item, money-only offer. Old raw vendor offers cannot prove a unit price. Revisit merchants on each character after updating; verified unit prices expire after 14 days or a client-build change.

### Compatibility and verification

- For WoW: Forever 1.60.1 / interface 16001. Existing manual shopping lists and public upload records retain their format. Learned recipes, plans, bag counts used for a preview, merchant unit prices and market history are local; optional-source prices are not saved.
- This exact release ZIP has **not been checked in the live game**. In-game layout, recipe selection, trainer spell identity, cooldown API behavior, persistence and coexistence still need player checks. Automated contracts and a real-browser website journey passed; those do not establish live-client compatibility.
- Open each profession to capture this character's recipes. Bags only: bank, mail and alt inventory are excluded. Recorder-only mode suppresses Everloot's profession decorations. No buying, posting, crafting or training is automated.
- The cheapest route is a bounded comparison, not a promise of a global optimum or live offers. Client files contain unreadable blocks and omit server changes; source assumptions and missing prices are shown. Large scan items may take longer to process. Archive acceptance steps are in `docs/2026-11-27-profession-profit-acceptance.md`.
- GitHub publication, the website download, CurseForge approval and the Discord announcement can become available at different times. Use the exact version shown by `/everloot version` when reporting a problem.

## [0.3.31] - 2026-11-26

Select a recipe in WoW: Forever's Professions window to see its materials cost and estimated profit per craft. Open Details for reagent quotes, expected output and the auction-house cut.

### Added

- A full scan from the same auction house can refresh the recipe estimate while it is open. Details identifies the source and age of the quotes and shows the finished item's listed units and lowest buyout when the scan includes it.
- Collection shows faction standing names beside reputation progress.

### Changed

- Everloot's Crafting Costs screen highlights the selected recipe and shopping-list result. Auction shopping lists show price caps, and Settings previews tooltip choices.
- Updates the bundled game data for WoW: Forever build 1.60.1.71139.

Recipes with missing prices show which quote is unavailable. The estimate uses asking prices and expected output, with the auction-house cut deducted from the finished item's value.

## [0.3.30] - 2026-11-24

The Everloot window reads at a glance: Collection opens on an overview of every area, Gold charts what you earned and
spent each day, and Professions has its own Ranks and trainers screen and a crafting cost breakdown. The Disenchanting
tab is removed: item tooltips now say whether disenchanting beats selling, after the auction house cut, and what your
own disenchants of that item gave. With the gold switch on, the addon also keeps your character's lifetime gold
statistics for private sync.

### Added

- Collection shows dungeon clears, and a compact green progress bar appears on player tooltips when the Desktop App has synced their shared progress.
- A kill's loot window also records the map and position you looted the corpse from, so the site can tell which zone a mob is farmed in. Inside an instance, or when the game gives no position, it records none.
- Collection opens on an overview of every area with its progress, groups each area's list under headings that count what is missing, adds Flight paths, and scrolls with the mouse wheel.
- The Gold view charts earned and spent per day with dates, a scale and hover details; Professions gains a Ranks and trainers screen and a Crafting costs list that shows profit or loss per craft.
- Gold links to Professions crafting costs. Select a recipe to see material subtotals, output, cost per item and estimated profit after the auction-house cut.
- The item tooltip compares disenchanting with selling and says what your own disenchants of that item gave; the Disenchanting tab is removed.
- With the gold switch on, the addon reads your logged-in character's lifetime gold statistics (total acquired, most ever owned, spending, auctions) into your file; they never go in an upload, and only the Desktop App's private sync sends them for a character you linked.

### Fixed

- Home fits 100,000 gold and more in its gold column (copper left off), the Gold chart's hour tooltips say UTC, a crafting price change that rounds to nothing shows a muted "0%", turning off the gold switch no longer says its rows may not have been uploaded, and the disenchant tooltip no longer rereads your disenchant history each time.
- The window is opaque, its resize grip no longer covers buttons, and Home shows full gold amounts, short dates and only the columns and counts that say something.

Lifetime gold leaves your computer only through the Desktop App's private sync (0.1.24) for a character you linked,
and everloot.app keeps it only while that character's Gold sync is on. Dungeon progress on player tooltips needs the
Desktop App 0.1.24 and shows only players who shared it. The bundled dungeon and raid data targets Forever build 1.60.1.71037.

## [0.3.29] - 2026-11-21

WoW: Forever players can scan prices and keep their gold ledger when the game stops reporting realm names.

### Fixed

- Open the Everloot tab at the Auction House and choose **Scan prices**. New scans and partial samples with an unidentified market stay on the character that took them. Look up prices by item and choose **Save scan** to keep the scan after a reload.
- Existing characters can still look up saved prices for their remembered realm. The local gold ledger and flight timings continue to work when the realm is unavailable.

Shared scans without a verified realm are held back. Blizzard auction prices remain available on everloot.app. The add-on loaded and completed a scan in the live Forever client on build 71037.

## [0.3.28] - 2026-11-21

The flight path bar knows how long a flight takes before you have flown it: InFlight's measured time for the whole route, or the route's length in the game files, from takeoff, and the flight map's destination tooltips show the same time. The bar's line is a row of Everloot diamonds that fill green behind your face, and the crest fills green when you land.

### Added
- The flight path bar shows the time left from your first trip on a route, and the flight map's destination tooltips show the same time: InFlight's measured time for the whole route where it has one (880 routes, MIT), else the length of the route's hops in the game files at 30 yards a second. Your own confirmed arrivals still replace the estimate after one trip. The bar's line is a row of small Everloot diamonds that fill green behind you as you fly, and the marker is your character's face alone, ringed in green, without the wyvern or gryphon. On a confirmed landing every diamond is green and the Everloot crest fills green for a moment.

## [0.3.27] - 2026-11-20

### Fixed

- Addon: **Open in Buy** on an Auction House shopping-list row searches Blizzard's Buy screen for that exact item name and keeps your wanted count, price cap and available market estimate in view. Live-client verification of this handoff is pending.

## [0.3.26] - 2026-11-20

At the auction house a bar across the top of the Everloot tab says what a scan is doing and how far along it is, the price lookup finds items by name again, and the panel sits cleanly over the house's own controls and portrait. Crafting cost rows show which way scan prices moved. A flight path bar traces each trip with your portrait and the Everloot crest. Drop tooltips are shorter, name the source when players agree on it, and say whether a rate is reported, verified or confirmed. The completion tracker is on in a new install so dungeon and raid kills reach your character page through the Desktop App; an install from before keeps its choice.

### Added
- A flight path bar traces the trip with your portrait, a mount icon and the Everloot crest; confirmed arrivals teach a local estimate for the next flight, and /everloot flight on|off controls it.
- Crafting cost rows show scan price direction and tiny price bars; hover for listed-unit changes, elapsed scan time, the 60-day median comparison and price swing, never estimated sales.
- While a scan runs, a bar across the top of the auction tab says what the scan is doing and how far it is: waiting for the house's listings, with the seconds and the most the scan allows, reading the listings, reading again the ones whose items had not loaded, or sampling search prices. It shows on the shopping page too and goes when the scan reports.

### Changed
- Compact item tooltip market and scan metadata, show drop rates with windows on one row, and date drop and disenchant evidence only when stale.
- Drop tooltips say whether a rate is reported, verified or confirmed.
- The completion tracker is on in a new install, so dungeon and raid kills reach your character page through the Desktop App; an older install keeps its choice.

### Fixed
- Drop tooltips say "an unnamed object" or "an unnamed NPC" when no source name is known; chat keeps the source id for debugging.
- The Everloot panel at the auction house sits above the house's own page controls, so the Auctions page's top tab, and the Sell page's item slot and Post button, no longer show through it; the house's dialogs still cover it.
- At the auction house, the NPC portrait and the ring around it sit whole over the Everloot panel's corner, and the Everloot heading starts right of the portrait.
- The auction tab's price lookup finds an item by name again. Forever has no global GetItemInfo, so a typed name never resolved and the hint came back; the lookup now asks C_Item and then the names the player's scans gave with their rows. Part of a name lists the matching scanned items with the scan's prices, and a name nothing matches says so instead of the hint.

## [0.3.25] - 2026-11-18

The Everloot window opens in the game's gold dialog frame with the crest centred on its top edge, grows or shrinks
from a corner grip, and Collection reads like a completionist list. At the auction house, one Everloot tab beside
Auctions holds the scan, price lookup and shopping lists, and the Sell tab warns when a vendor pays more than your
price brings in after the cut. Herb, ore and skinning loot records your skill in that profession, and tooltips estimate what
armor and weapons disenchant into. Settings are grouped into five pages.

### Added
- A herb, ore or skinning loot window carries your rank in that skill (`gatherSkill`, from the game's profession book, with the race and gear bonus added, as a node's requirement counts it), so the site can say what skill players had where a herb or ore was gathered; the gathering areas behind the Herbalism and Mining pages gain the lowest and middle rank once 3 installs report one (not shown on the pages yet). Protocol 2.4.0 (record protocol 1.17.0).
- The auction house's Sell tab says, under Post, when a vendor pays more than your price brings in after the house's cut (5% at faction houses, 15% at goblin ones), when the gain over a vendor is smaller than the deposit you lose if it does not sell, when this house's current market value after the cut is below the vendor price, and when disenchanting looks better. It never changes a price or posts; Auction House settings turn it off.
- Armor and weapons you see or disenchant are recorded with their item level, so the site can place a disenchant in its band when the game files give the item no level (about one in five disenchants so far).
- Item tooltips show a disenchant estimate for armor and weapons: the value of the materials their band gives at your house's prices ("at least" when a material has no price), each material's chance and units, and whether the materials, the auction or a vendor pays more, from the disenchants players recorded; an Options checkbox turns it off. A Disenchanting view in the Everloot window keeps your own disenchants on this computer (never uploaded): materials received, their value now and, where the ledger knows it, what you paid.

### Changed
- The Everloot window opens inside the game's gold dialog frame, the gold of the minimap button's ring, in place of the thin bronze edge; the resize grip moves inside the frame. The settings page and the raid panel keep the bronze edge.
- The Everloot window's crest sits centred on the top of the gold frame with EVERLOOT in gold beneath it, in the game's quest title lettering, like a title crown; the open page's name moves to the top-left corner.
- Easier reading in the Everloot window, settings, auction house tab and plan workspace: words use the game's own Friz Quadrata and nothing is smaller than 12 px (was 10 to 11 px, mostly in Arial Narrow); Arial Narrow stays only for figures, dates and the tight Home lists, also at 12 px. Home's character columns and the Collection list were re-spaced so the larger text still fits. Home's Missing list now sits under the realm line, so a long class or realm name ("CAMWOW US1 Realm 4 PvP") no longer runs into it. Needs an in-game check before release.
- The minimap button is built like every other addon's (LibDBIcon's gold ring, dark background and the crest's diamond) and sits on the minimap's edge at the top-left instead of off its corner; drag it around the edge to move it, and the spot is kept. The button drawer is a slimmer panel with a one-pixel edge, evens its rows (eight buttons are two rows of four) and opens on the side away from the map. Needs an in-game check before release.
- The Everloot window has a grip in its bottom-right corner, as the game's chat windows do: drag it to make the whole window bigger or smaller (three quarters to one and a half times, never larger than the screen), right-click it for the normal size; the size is kept. Collection draws its lists as completionist addons do: a green check for done, a red cross for missing, headings in the game's gold and a percentage in each summary ("Titles: 1 of 3 (33%)"). Needs an in-game check before release.
- Collection works like a completionist addon: headings open and close with a count of what is done under them, rows carry icons, item quality colours and the game's tooltip, and the mouse wheel scrolls. Each boss in Dungeons & raids opens on its drops from the Desktop App's price file (public rates, three installs), found by the creatures this install saw in the fight or else by the boss's name, with whether each mount, pet, toy or appearance is collected. New Mounts, Pets and Toys sections read the game's journals. The Collection's instance list is refreshed to the 2026-11-17 player agreement (Deadmines, Scarlet Monastery and Excavation Site: Wetlands join). Needs an in-game check before release.
- The auction page has one scan toolbar, a Search button beside item lookup and a separate Save scan footer action; scanning help moves to a hover, cooldown text is shown once, and the Everloot tab matches the native tabs' bottom edge and height with one selected page.
- Auction scans live in one Everloot tab with price lookup and shopping lists. The scan button shows when it is scanning or cooling down, and the recurring floating scan prompt is replaced by a one-time chat introduction.
- Settings are grouped into General, Tooltips, Auction House, Helpers and Data Sharing in both modern and older game Options. Settings inside the Everloot window keep that window's appearance.

### Fixed
- The Everloot auction page has an opaque background and covers the native search bar, so Blizzard's categories, search controls and auction rows cannot show through its text.
- The native auction tab no longer anchors to itself or joins Blizzard's display-mode tab list. Clicking the selected Buy, Sell or Auctions tab can return directly from Everloot. A failed panel stays hidden and leaves one fallback scan action.
- The Everloot auction tab sits beside Auctions with the same gap and size as Blizzard's tabs instead of over it, the page's results span the full window with the scroll bar at its right edge, and the scroll bar shows only when a result is longer than its area.

## [desktop-v0.1.23] - 2026-11-17

Goes with addon 0.3.24. Private sync now sends only raid lockouts, boss kills and titles: Blizzard's character API gives
everloot.app gear, talents, professions, stats, PvP, achievements and reputation. A new install sends the player pages
with the uploads, which helps the armory find more characters; an install from before keeps its choice, and Settings
turns it off.

### Changed
- A new install starts with "Send the player pages with the uploads" on, and an install from before keeps its choice. Private sync stops sending gear, talents, professions, stats, PvP, reputations and achievements; raids, boss kills and titles still go. The Characters page no longer shows gear, achievements, reputations, quests, professions or talent builds.

### Fixed
- The command-line uploader: retry failed watch uploads with bounded backoff, honor Retry-After across accounts, and queue saves without overlapping sends.
- Restoring the oldest backup keeps the selected save and an undo copy, even within the same second.
- The command-line uploader: watch mode waits for the first account save and finds new accounts without a restart, refreshing prices for every discovered account.

## [0.3.24] - 2026-11-17

Choose what Everloot does for you. On its first load every install asks once: Everything, Collect data only (drops,
vendors, recipes and the auction scans you start, with no tooltip lines, window, minimap button or helpers, so
Auctionator and your other addons stay in charge), or Choose myself. `/everloot setup` asks again. The addon is
lighter: it no longer records gear, talents, professions, stats, PvP, achievements, reputation or completed quests,
because Blizzard's character API gives everloot.app those, and it deletes them from your saved file. Empty loot
windows are now recorded, so drop rates restart counting from this release. Player names are on in a new install;
`/everloot players off` turns them off and deletes the rows. Checked in the live Forever client on 2026-11-17.

### Added
- Optional local bag, bank and mail snapshots keep item counts and observation times; capture starts off and snapshots never upload.
- Every install, new or updated, is asked once which features to use: Everything, Collect data only (collection and the auction scans you start, with no tooltip lines, window, minimap button or helpers, for players who keep Auctionator or other addons), or Choose myself. The window says where to get the Desktop App, and `/everloot setup` asks again.
- Recipe and trainer observations keep optional profession skill-line IDs; trainer links also retain spell or product IDs when available, alongside localized names.
- A kill's loot window with nothing in it is now recorded, tied to the one dead creature you could loot (interact, mouseover or target), as a loot row with no items and no coin, once per corpse, and the site's drop rates, loot tables and open data count it in the source's windows (protocol 2.3.0, `sourceEvidence: "empty-window"`). Until now an empty corpse never reached the site, so drop rates for anything that does not always drop read too high.
- Auction house buyouts now keep the item and count they bought in the local gold ledger (item listings by their link or the house's name and the search result's quantity; commodities by the confirmed item and quantity), so the tooltip's "Your average paid" line and per-item purchase reports have something to read. The uploaded record is unchanged.
- Named sharing retains Forever surnames so uploads can discover full armory identities, including guildless characters; anonymous collection stays unchanged.

### Changed
- Gear, talent builds, professions, character sheet stats, PvP standing, achievements, reputation and completed quests are no longer recorded, since Blizzard's character API supplies them to everloot.app; the first load deletes any such rows from the saved file. Titles, raid lockouts, boss kills, the catalogs, gold, the census, player names and world data stay. The window's Collection and Home read achievements, reputation and quest chains from the game instead. Player names are on in a new install, said once in chat and in the feature chooser; an install from before keeps its choice.
- New installs leave other addons' minimap buttons in place by default; existing players keep their drawer setting and can still use /everloot buttons on.
- Auction scan messages name everloot.app/upload alongside the Desktop App as a way to send the saved file.
- Grouped auction sales show paid transactions per day and paid units per day separately beside the last sold date. Pending and unmatched notices affect neither rate.

### Fixed
- Settings stays inside the Everloot window, counts every populated record kind and names item facts; a Full / Compact / Off selector controls tooltip detail without changing recording.
- Site: Blizzard posts in Changes show blue quote cards with the poster, role badge and source chip; builds stay compact.

## [desktop-v0.1.22] - 2026-11-11

A Reports page for your local ledger, a guide that covers every page, and price files fetched and written per auction
house. Addon 0.3.23 reads that per-house file: update the addon and the Desktop App together, then `/reload`, or
tooltips show no community prices. Builds are still unsigned.

### Added
- Reports shows your local ledger by day and item, with period, account, character and item filters, cumulative totals and a comparison with the previous period.

### Fixed
- The guide covers every page and signing in, setup points to `_forever_`, and empty Addon and Market panels offer Open Settings or Refresh prices.
- The command-line uploader: when two account folders carry the same install id (a copied WTF folder), upload history is kept whole, as the
  Desktop App already does. Before, each account's upload trimmed the other's, and the next run sent those events again.
- The price file is fetched and written per auction house, and the Market page lists each realm's houses
  apart. The Characters page keeps two characters with the same name and realm apart.

### Changed
- The command-line uploader: the command line's `main` takes its uploader, price refresher, file watcher and console as an optional argument,
  with the real ones as defaults, so the watch and prices loop is tested with fakes (upload then prices on each settled
  write, prices alone, a failed refresh that keeps the previous file, upload never writing prices). Nothing it sends changes.

## [0.3.23] - 2026-11-11

Release channel: Alpha

Shopping lists at the auction house, a Crafting costs page with each recipe's reagent cost and profit, your own sale
history in item tooltips, and a Gold Overview with profit for the period. Collection adds your quest chains and a
Dungeons & raids section that lists your own boss kills, kept on your computer. The settings are split into four short
pages under Everloot in the game's AddOns list. Community prices now come from your own faction's auction house:
update the Everloot Desktop App to 0.1.22 at the same time and `/reload`, or tooltips show no community prices. Not yet
known in the Forever client: whether open-world boss kills are reported (`/everloot status` counts them).

### Added
- Collection lists dungeons, raids and unconfirmed world bosses, with local boss kills and weekly lockouts.
- The Collection tab gains a Quests section, each quest chain you have started with how many of its quests are
  done, and a This character / Account switch. Account counts every character you log in with and names the one that
  has each achievement, title, reputation, lockout or chain. It reads what the completion tracker already keeps;
  nothing new is recorded or uploaded.
- `/everloot where` finds an item's drops and vendors or an NPC's locations in your own saved sightings, with counts and a site link.
- The window's Professions tab has a Crafting costs page: each recipe you have recorded with its reagents' cost
  at market value (or a cheaper vendor price), the product's value per item and an estimated profit assuming one item
  per craft, sorted by that estimate or name, with the price file's age. A reagent without a price shows the cost as unknown, never zero. Pick a recipe
  and a count for a what-to-buy list of reagents and their total.
- Item tooltips show your own history with the item on this realm, from the gold ledger in your saved file:
  your last sale (day and price per unit), your average sale and units sold over the last 90 days, sales waiting for
  their mailbox letter, and what you paid where the ledger knows it. An item you never sold says nothing. Three new
  switches on the settings page turn prices, your history and sources in tooltips on or off; all start on.
- The Gold Overview shows earned, spent and profit for the selected period and character or account, with daily averages, top items and pending sales.
- Shopping lists. The Everloot tab at the auction house has a Shopping list page: named lists of items with a wanted count and an optional max price per unit, each beside the price file's market value and its age, and a Search button that sends one auction-house search per press when the client's throttle allows (the lowest buyout found shows in the row; you buy from the Buy tab yourself). The Professions tab's what-to-buy list adds a recipe's reagents. Saved in your file only, up to 10 lists of 50 items; bags and bank are not read.

### Fixed
- The other addons' buttons in the Everloot minimap drawer no longer look greyed out. LibDBIcon locks each
  button under the drawer's panel, so the drawer now lifts that lock before raising them above it.
- Tooltips, `/everloot price` and crafting costs read the community price of your character's own auction house,
  or the open auctioneer's, and say which. An older price file keyed by realm alone is not read, since its values may mix
  both factions; the tooltip and `/everloot price` say so, also beside your own scan. Your own scans are kept per realm
  and house; an older scan that did not record its house says so. Update the addon and the Desktop App together, then
  `/reload`: the 0.3.22 addon release or earlier shows no community prices from the new price file.

### Changed
- The settings are split into four short pages under Everloot in the game's AddOns list: General, Auction
  house, Shared with Everloot and Your characters. Everloot itself is an overview of what your saved file holds.
  The Ask box left the settings page, because an answer needs the Desktop App and two reloads; `/ask` still works.

## [desktop-v0.1.21] - 2026-11-10

The Characters page's week matches the Gold tab, and the price file reader accepts the optional `sources` block
addon 0.3.22 can show (the app does not write it yet). Builds are still unsigned.

### Added
- The EverlootPrices slot file can carry a `sources` block after the drops (public vendor NPC ids and a
  reagent-of count per item, checksummed like the drops, with the vendors' names outside the checksum). The block is
  optional: a file without it is read as before. The Desktop App does not write it yet.

### Fixed
- The Characters page reads the addon's local ledger (`EverlootDB.ledger`) from the save file beside the
  `money_event` rows, so its 7-day net is the Gold tab's "7 days" for the same character (today and the six UTC days
  before it) and repairs, vendor purchases, trades and mail appear in money by category, marked local only. Uploaded
  rows count only from before the ledger's first event, as the Gold tab reads them. Nothing recorded or uploaded changes.

## [0.3.22] - 2026-11-10

Release channel: Alpha

The Everloot window is rebuilt around Home, Gold, Collection, Professions and Settings, with a gold ledger that
stays on your computer. Tooltips can say who sells an item, what it is a reagent for and where it drops. The census
also counts players the game shows a nameplate for (race, class, level and faction only). The tooltip lines come
from this install's own sightings; public vendors and reagent counts show once a Desktop App writes them into the
price file, which none does yet. Not yet seen in the Forever client: the window, the ledger's mailbox, repair, trade and mail reads, and the nameplate census pass the
addon's tests only.

### Added
- Item tooltips and `/everloot price` end with up to three muted lines from this install's own rows: "Sold by
  <NPC> (your sighting)" from the vendor windows it opened, "Reagent for n recipes you know" from its recipe colours,
  and "Seen in <zone>" for a drop source it met. Without own rows the price file's public vendors and reagent count
  show instead, when the file carries them. Display only; nothing recorded or uploaded changes.
- The Gold tab's Overview chart follows the period buttons (today, 7 days, 30 days, or all for the ledger's
  90 days), one bar a day; Sales shows the auction house's cut beside each sale's deposit, and the by-item rows show
  sales per day over the period and the last sold day. Display only; nothing recorded or uploaded changes.
- Each Professions block lists the next recipes a trainer teaches at or above the current rank (up to three,
  lowest rank first) with the cost and the trainer's name, from the trainer rows the install already has, or says to
  open a trainer's window; under the blocks, "Other characters" lists every other character's professions and ranks
  from the local roster. Display only: nothing recorded or uploaded changes.
- The Everloot window's sidebar is now Home, Gold, Collection, Professions and Settings. Ask, Build plan and
  Auctions left the sidebar; `/ask` and `/everloot plan` still work.
- Home lists every character this install has seen (gold, level, professions, raid lockouts, last seen) with
  realm and account totals and a "This week" line. "What you've added" moved to the Settings page.
- Home says what this character is missing, under the portrait: achievements left, factions not exalted, titles
  not held, professions with no recipe read and this week's raids with bosses left, counted from the rows Collection
  and Professions already show; each line opens that tab. With the completion tracker off the strip says so and offers
  Collection's Turn on button. The gold box adds "Account this week: +in / -out" over every character under this
  character's own week line.
- The Gold tab has Overview (gold by character and realm, the last 30 days as bars), Ledger (by category, day or
  receipt), Sales and Session. It reads a new local ledger, `EverlootDB.ledger` (5,000 events or 90 days, 2,000 sales,
  400 daily closes per character), and a local roster, `EverlootDB.roster` (options row "Your characters"). Neither is uploaded.
- Each auction sale is recorded by item from the mailbox invoice (item name, count, price after the cut,
  deposit) when you collect the letter. The buyer's name is not read.
- Sales lists a sale as "sold, gold pending" from the moment the game says a buyer was found, and the same row
  turns "paid" when you collect the letter. A letter collected after 48 hours still fills its row.
- The ledger records repairs and vendor purchases at an open merchant (a guild-bank repair costs you nothing and
  is left out), gold traded with another player, gold sent with a letter, and gold in a letter from one of your own
  characters. With the account selected, gold moved between your own characters leaves the totals and shows on its own
  line, "Moved between your characters". These categories stay in the local ledger and are not uploaded.
- The Gold tab's Today, 7 days and 30 days start at UTC midnight, so the first day is a whole day.
- Collection tab for achievements, reputation, titles and raid lockouts (needs the completion tracker on) and a
  Professions tab with each profession's rank and recorded recipe colours.
- Player names stay off by default, and the addon now asks once, in game, whether to turn them on. The question
  comes a few seconds after the first loading screen, never in combat, and says what is recorded (name, realm, race,
  class, level and guild of your characters and of players you target, mouse over or group with), how to turn it off
  (`/everloot players off`) and where to hide a character (everloot.app/players/opt-out). After an answer, or a choice
  made with `/everloot players on|off` or the settings page, it is never asked again.
- The census also counts players the game shows a nameplate for, at most 10 new ones a second: still race, class,
  level and faction only, never names. The players module still never reads nameplates.
- With the completion tracker on, the addon keeps each of your characters' professions (rank of max rank) and this
  week's raid lockouts, latest state only, for Home and the Desktop App's Characters page. They stay on your computer.
- A linked character's active talent build is kept as a local row the Desktop App can sync to its page; the
  anonymous talent snapshot is never synced. `/everloot completion off` deletes it.

### Fixed
- The in-game help line, the README's command table and the site's addon guide list the same commands, with
  `version`, `planner`, `gph hide`, `gph cut on|off`, `plan hide|clear`, `window`, `vendor`, `mail`, `link` and
  `plan <number>` where one list had left them out; the guide says a left-click on the minimap button opens the window;
  the README's file tree names every module; and a contract test fails when the three lists drift.
- A loading screen inside the minute after the last gold snapshot writes no new row unless the balance changed;
  the last snapshot's time is kept in the saved file, so a /reload no longer adds a row each.
- The button drawer leaves the minimap buttons to MinimapButtonButton when that addon is loaded, and to any
  addon that takes a button after Everloot did. Before, both gathered the same buttons and hovering the crest opened
  an empty Everloot panel over the other addon's, which dimmed every icon under it. The drawer's cells also leave
  room for a LibDBIcon ring, each button draws above the one before it, and the panel is the window's own canvas and
  bronze edge with a thin bar in the window's green down the side that faces the crest.
- The PvP row keeps a character's last honorable kill count when a read comes before the Statistics tab has
  loaded, and skips a statistic the game flags to skip. A talent choice past the site's range is left off that node
  instead of failing the whole talent row on sync.
- An item's name and quality are recorded once, not again in every loot window and on every vendor that sells
  it, and a vendor is recorded once per UTC day unless an item, a price or a limited stock changed. Before, about ten
  vendor visits filled the 2,000-row cap for item names and every new name after that was lost.
- The Everloot price block shows once per hover. Comparing an item opens the game's comparison tooltips beside
  the main one, and each of them carried the block too, so one hover read it up to three times.
- A guild roster snapshot is stored at most once every six hours, and not when the roster reads the same as
  the last one; a raid lockout is stored once until a boss goes down or the week resets, and an expired one not at
  all; attendance is stored once per set of people in a raid run. Before, every guildmate's login or logout stored a
  whole snapshot (about 50 KB for a 500-member guild) and every loading screen stored the lockouts again.
- A partial price sample (the search-based fallback when a full scan cannot run) keeps only the newest earlier
  sample of that realm before it stores, so two samples no longer fill the 2,000-row `auction_scan` cap and later samples no
  longer report "stored 0". Another realm's rows stay.

## [desktop-v0.1.20] - 2026-11-06

### Added
- Private sync now sends three more parts of a linked character: the active talent build, the character sheet's stats
  (attributes, attack power, hit, crit, haste, expertise, spell power, healing, armor, defense, dodge, parry, block) and
  PvP standing (rank, rank points, top rank, season, lifetime honorable kills). They come from the addon's next
  release, which records them with the completion tracker on. As before, only characters you linked are sent, and
  everloot.app keeps only the categories you switched on for that character on /account.

### Changed
- The Characters page no longer says professions and raid lockouts stay on your computer. They never go in an upload,
  and private sync sends them only for a character you linked.

## [0.3.21] - 2026-11-06

Release channel: Alpha

Drop rows name their source even when you never met it, with the names the site knows. Needs Desktop App 0.1.18 or
later to write the names into the price file. Not yet seen in the Forever client.

### Changed
- A tooltip's drop row names its source from the price file when you never met it: "Drops from Battered Chest" instead
  of "Drops from object 106318", and `/everloot price` says "Battered Chest (object 106318)". A name your own client
  showed still comes first, and a source the site has no name for keeps its id.

## [desktop-v0.1.19] - 2026-11-06

### Added
- Private sync of your linked characters. Signed in with a key made with "Sync my linked characters" on everloot.app,
  the app sends the characters you linked from this save file after each upload: the newest gear, professions,
  reputations, raid lockouts, and achievements and titles. The site keeps a category only when you turned its sync on
  for that character on /account. A capture the site has kept is not sent again; a changed one is, and so is one for a
  category whose sync is off or a character not linked yet, so turning sync on later still fills it in. Talent builds
  are not sent yet: the addon's talent rows do not say which character they belong to. A key without that permission
  gets one line saying which key to make.
- The Characters page shows each character's professions and this week's raid lockouts once the addon records them
  (the next addon release). They stay on your computer: no upload sends them.

## [desktop-v0.1.18] - 2026-11-06

### Changed
- The app keeps the Everloot addon up to date on its own: a newer release installs into a game folder that already has
  the addon, checked against the release's checksums, and the app says so once: "Everloot addon updated to X. Type
  /reload in game." Settings → Game has the switch, "Keep the addon up to date", on by default. With it off, or when
  an install fails, the tray's tooltip and menu show "Addon X available", which opens the Addon page. Before, the only
  sign was one silent notification per version, easy to miss while the game is full screen.
- The price file names the drop sources the site knows, beside the drop rates, so addon 0.3.21 and later can name a
  source you never met ("Drops from Battered Chest" instead of "Drops from object 106318").

### Fixed
- On macOS the app no longer logs "Unable to set login item" on every start. Start-up registers a login item only when
  "Start when I sign in" is on; Settings still applies the switch either way.
- The game-folder hint on the first-run screen shows a macOS or Linux path on those systems, not a Windows one.

## [0.3.20] - 2026-11-06

Release channel: Alpha

RP-PvP realms whose name ends in one word, "RPPVP", get their ruleset in the tooltip header. Not yet seen in the
Forever client.

### Fixed
- On a realm whose name ends in RP-PvP written as one word ("CAMWOW US1 Realm 9 RPPVP", as players copied Forever's
  realm list), the tooltip header splits RP-PvP off in its own colour, as it does for the other rulesets.

## [0.3.19] - 2026-11-05

Release channel: Alpha

Drop rows in item tooltips name the creature or object they come from, when you have met it. Not yet seen in the
Forever client.

### Changed
- A tooltip's drop rows name the sources you have met, as your client showed them: "Drops from Defias Bandit"
  instead of "Drops from NPC 116", and `/everloot price` says "Defias Bandit (NPC 116)". The names come from your own
  NPC and object sightings and what you looted, already in the saved file; nothing new is written. A source you never met
  keeps its id.

## [0.3.18] - 2026-11-05

Release channel: Alpha

Item tooltips read like the game's own: each price on its own row with gold, silver and copper icons, your realm and
its ruleset in the header, and drop rates beside their sources. The minimap button gathers other addons' buttons.
None of this has been seen in the Forever client yet.

### Changed
- Item tooltip prices are two-column rows, the label on the left and the amount on the right in the game's
  gold, silver and copper icons (Market value, Min buyout, Historical, your scan's min buyout and value, and the
  vendor sell price when the client knows it), with dates, units, reporters and warnings on muted lines beneath. The
  Everloot header names the realm with its ruleset (PvP, PvE, RP, RP-PvP, Hardcore) split off in its own colour, and
  says once that amounts are per unit. Drop rates sit in the value column too, their loot windows and installs beneath;
  the note for what is missing drops its own "Everloot:". The Auction House tab's lookup shows the same rows in a
  scrolling result, and Home, Options and the Auction House tab share one native style. `/everloot price` prints the
  same amounts as plain text.

### Added
- The Everloot minimap button gathers other addons' minimap buttons. Hover the crest to see them in a small
  panel; its clicks work as before, and Blizzard's own buttons stay where they are. It is on by default and covers
  buttons made with LibDBIcon, which most addons use. `/everloot buttons off`, or the switch in the settings, puts
  them back after a `/reload`.

## [0.3.17] - 2026-11-05

Release channel: Alpha

Fixes from the first night of WoW: Forever. Quests, vendors and recipes now reach everloot.app from the live client,
and the minimap button wears the Everloot crest. Quest and vendor capture follows the build's own API documentation and
merchant window; it still needs to be seen working in game.

### Fixed
- Quests you accept and vendors you open are recorded again. On launch night no install sent a single quest or vendor:
  Forever's client uses the modern quest log and merchant calls, and the addon now reads them.
- Recipe collection no longer stops within hours. Every install paused it at its 2,000-row limit on night one, filled
  almost entirely with recipes the player had not learned, which the site does not use. Only learned recipes are kept
  now, and only the ranks that narrow a skill range. On first load the addon drops the unused rows and starts again.
- The minimap button and the in-game addon list show the Everloot crest instead of stock game icons.

## [0.3.16] - 2026-11-05

Release channel: Alpha

Layout fixes for the Options and auction-house panels reported from the live Forever client.
The corrected layout still needs in-game verification; automated UI contracts do not verify the game renderer.

### Fixed
- Settings scroll within the Options panel, keep Reload reachable, and fit the Ask controls inside the panel.
  Wrapped descriptions retain enough space at smaller panel sizes.
- The auction scan prompt fits its wrapped explanation and button; the backup scan action sits below the
  auction window instead of overlapping Search. Scan cooldowns and click-only behavior are unchanged.

## [0.3.15] - 2026-11-01

Release channel: Alpha

Live-client verification is pending. This is a pre-release for WoW: Forever 1.60.1, not a verified stable build.
None of the changes below has been run in the Forever client yet: the one-line login message, the price-file hint,
the `/ask` no-answer message, `/everloot link`, the fuller recipe read and the auction fallback sample still need
an in-game check. The 0.3.14 Home window and the collection checks listed there also remain unverified.

### Added
- `/everloot link <code>` and `/everloot link clear`, for tying the character you are playing to your everloot.app
  account. Linking is not open yet: everloot.app does not hand out link codes, so there is no code to type for now.
  The command itself is in place. A code in the right shape (like `EL-7K3Q-9P`) saves your own character's name,
  realm, race, class, level and faction in your Everloot file and asks you to `/reload`; a code in the wrong shape
  is refused. Nothing is sent from the game. `/everloot link` on its own explains the command and how many link rows
  your file holds, and `/everloot link clear` deletes them all. At most 10 are kept.

### Changed
- Logging in or `/reload` prints one line instead of the full status: the version, how many modules are on and off,
  any that could not start and any collection paused at capacity. `/everloot status` still shows everything.
- `/ask` messages name the Everloot Desktop App (with Ask turned on) instead of the companion.
- Raid buff data now comes from the game files of build 1.60.1.70707.

### Fixed
- Without the Desktop App's price file, item tooltips showed only your own scans and never said why. The first
  tooltip now says once per install, in chat, that community prices come from the Everloot Desktop App, and that
  `/everloot price [item]` shows what Everloot has for an item.
- A question asked with `/ask` that still has no answer two loads later now says so once, and tells you to open the
  Everloot Desktop App with Ask turned on (from everloot.app/addon) and `/reload`. The question stays saved until answered.
- Recipe recording reads the full recipe list when the game offers it, keeps each recipe's id and whether you have
  learned it, and no longer counts a recipe you have not learned toward your craftable skill ranges. Your
  profession window filters are left as they were. Turning profession collection off also stops a read in progress.
- When an auction scan you start cannot run or times out, Everloot can fall back to a browse search that records
  real listing prices as a partial sample, clearly labelled as such. It respects the auction house's query limit,
  stops when you close the auction house or turn collection off, and never presents the sample as a full scan.

## [0.3.14] - 2026-10-30

Release channel: Alpha

Live-client verification is pending. This is a pre-release for WoW: Forever 1.60.1, not a verified stable build.
The new window's layout, fonts, crest texture and interactions still need an in-game check. Disenchanting,
skinning, pickpocketing, lockboxes, selling greys, repairs and auction-mail collection also remain unverified
in the live client. Optional convenience helpers stay off until enabled.

### Added
- An Everloot Home window, opened from the minimap button or `/everloot window`: your character, gold on hand
  and its peak, recorded money by source, gold per hour with Pause/Resume, professions with skill bars and saved
  record counts. Missing values show a dash. The window is built on first open; a UI error closes it while
  recording continues. The **Everloot window** setting turns it off.
- A dark panel with a bronze game border, game fonts and the Everloot crest. Item tooltips keep their existing
  price and drop lines under one Everloot header. Other sidebar views open existing panels or say coming soon.

### Fixed
- Values the client marks secret (a unit's GUID or name, a position, a chat line) count as missing instead of
  raising an error that stops capture. An uncached item's stand-in name is no longer recorded.
- The minimap contract tests now execute in CI, covering the no-minimap fallback, one button and the ask box.
- A temporary `/ask` failure leaves the question queued for a later answer, shows the failure once and says
  how many questions are still waiting. A missing answer file no longer hides the waiting count.

## [0.3.13] - 2026-10-29

Release channel: Alpha

Live-client verification is pending. This is a pre-release for WoW: Forever 1.60.1, not a verified stable build.

### Added
- `/ask` carries the realm you are on, so a price question such as `/ask price 2589` needs no realm in its words. The
  Desktop App or companion answers it from the recorded market, with no AI provider needed.
- `/ask` also carries your character's class, level and zone, for that answer only: "here" (or "aquí") is looked up as
  your zone and "my class" (or "mi clase") as your class. The question queue never leaves your computer, and your
  class and level are not kept.
- Talent plans keep their spend order. A plan from the site or the Desktop App shows the next point only when its
  order is known; an unordered plan lists the talents you can take without inventing a sequence.

### Changed
- Price tooltips say the community price is per unit and blends every auction house on the realm. An item whose
  newest public day is old is marked stale, and a price file the Desktop App or companion has not refreshed for a
  while is flagged separately.
- The raid buff data is stamped with game build 1.60.1.70685.

## [0.3.12] - 2026-10-24

Release channel: Alpha

Live-client verification is pending. This is a pre-release for WoW: Forever 1.60.1, not a verified stable build.

### Added
- While `/everloot players` is on, a boss kill inside a dungeon or raid with your character in a guild writes a
  `guild_kill` row: guild, realm, faction, encounter, instance and time, never a character name. At most 60 a UTC
  day; `/everloot players off` deletes them with the player rows. The players module now also reads
  `UnitFactionGroup` (the guild's faction) and `GetInstanceInfo` (the instance the kill was in), on your own
  character only. The site's guild ladder, built from these rows, stays off until its switch is turned on.
  Design: `docs/design/specs/2026-10-24-guild-board-design.md`.

## [0.3.11] - 2026-10-24

Release channel: Alpha

Live-client verification is pending. This is a pre-release for WoW: Forever 1.60.1, not a verified stable build.

### Added
- A Talents / Raid workspace opened with `/everloot` or the minimap. Build on the website, choose
  **Copy for addon**, then paste into the matching tab and choose **Import**.
- Talent progress, next-point guidance and click-through highlights, with one Everloot window at a time.
- Raid plan imports compare class counts by group beside the current roster's buff check. Plans stay local;
  the addon cannot identify players from a plan or verify their talent choices. No points are spent or players moved.
- Copy imported plans or the current raid back to the website. Right-click the minimap button for settings.

### Fixed
- Mail collection stops retain an unresolved money transfer until its event or timeout clears it. An early
  restart asks for another click rather than automatically taking the same pending money again.
- Planner links handle saved builds, second-set-only links and differing game builds; damaged imports keep
  the last valid plan. Workspace preference survives reloads without opening a second guide panel.

## [0.3.10] - 2026-10-23

### Added
- Addon, protocol and site: item numbers players see. When the game shows an item's tooltip, the addon records
  its armor, block, damage per second, stats and resistances for the plain item, with the client build (record
  kind `item_fact`, protocol package 1.15.0, record protocol 1.8.0). The item page, the site's hover card and the
  embeddable card show a number in place of its `[?]` once three installs on the newest build agree, with the
  installs, the build and when it was last seen; a line installs disagree on stays `[?]` and says so. MCP tools
  are unchanged. Not yet run in the Forever client.
- Addon and desktop app: item tooltips show where an item drops. The Desktop App writes the public drop rates
  (three installs looted the source) into the `EverlootPrices` file beside the prices, at most once a day; the
  tooltip and `/everloot price` show up to three sources as drops of loot windows, with installs and the upload
  date. With the file in the game, a missing price or drop source is said in one grey line. Nothing new is
  written to SavedVariables. Design: `docs/design/specs/2026-10-21-addon-value-loop-design.md`.
- Places for the world map. When an NPC's window opens (merchant, gossip, quest, trainer, flight map, bank,
  auction house, stable, innkeeper) the addon records where you stand as that NPC's place, with the service the
  window offered, once per NPC, service and zone. When you loot a herb, ore vein, chest or other object, its loot
  row gets where you stand, how you opened it (from the spell you cast) and the object's name. Trainer rows name
  the trainer. Event names and spell arguments not yet seen on the Forever client are read defensively: a missing
  one records nothing. Launch-day checks: `docs/2026-10-21-addon-0.3.10-launch-checklist.md`.

### Changed
- Targeting or mousing over the same NPC at the same spot (to 1 unit on the map's 0 to 100 scale) records it
  once, not every time. NPC window rows and object loot rows have their own 2,000-row room, apart from
  targeting rows and creature loot, so a full targeting or corpse share pauses only itself.
- An object's name comes only from a herb, ore or chest cast, never from another spell's target (such as a
  player you healed). A fishing cast counts for 30 seconds, for a slow bite.
- The raid buff list (`/everloot raid`) is read from the game files of build 1.60.1.70532.

## [0.3.9] - 2026-10-21

### Added
- A button at the top-left of the minimap, the way every other addon in the game is found. It opens
  Everloot's panel, so nothing needs a command typed any more.
- A box at the top of that panel to ask Everloot a question. The question goes into your file, the
  companion answers it with its sources, and `/reload` prints the answer in the chat, exactly as
  `/ask <question>` does.

## [0.3.8] - 2026-10-21

### Fixed
- The player pages record the players you see again. The module asked the client for a name and a realm
  and skipped anyone whose realm was not empty; the beta client answers every unit with its server, so
  every player was dropped and no page ever had anything on it. It compares the realm with ours now, and
  only a realm that is not ours is another realm.

## [0.3.7] - 2026-10-20

### Added
- An Everloot settings page in the game: Esc > Options > AddOns > Everloot, or `/everloot options`. One switch
  per module and for the auction scan prompt, each saying what it records and where it goes, and a Reload now
  button. A switch with a `/everloot` command runs it, so turning the census, players, completion or addon
  list off deletes their rows exactly as in chat. Clients without the options API get it as a window.

## [0.3.6] - 2026-10-20

### Added
- An Everloot tab at the auction house, after Blizzard's tabs. It has a Scan this house button with the
  cooldown, says whether the last scan is in your saved file yet, has a Share now button (a `/reload`, so
  the Desktop App can send the scan) and looks up an item's price with the tooltip's lines. Shift-click an
  item into its box. It never posts, bids or buys, and a scan still starts only from your click.

### Changed
- Auction scans are on in a new addon install, which says once at the first auction house what a scan
  reads. An install where scans were turned off keeps them off.

## [0.3.5] - 2026-10-20

### Changed
- The census starts on in a new addon install and says so once in chat; an install from before keeps it
  off until `/everloot census on`. The Desktop App sends census rows with its uploads when the player leaves
  the census box ticked on its setup screen, or turns it on in Settings; a setup finished before this keeps
  it off. Still never names, guilds, gear or places, and the site shows only totals.

## [desktop-v0.1.17] - 2026-11-03

### Added
- Desktop App: Geist and Geist Mono ship with the app, so the type is the same on every computer instead of
  falling back to the system font where Geist was not installed.
- Desktop App: a title bar above the page says where you are and whether the app is watching a save file, or
  paused.
- Desktop App: Upload, Market and Ask carry a word in the sidebar for what they are doing: Working, OK, Failed,
  Waiting, Off or Paused.
- Desktop App: an empty page says why it is empty and what fills it. Characters, Upload, Market, Ask, Log and
  Changes each name the real cause: no game folder chosen, no `Everloot.lua` under the folder yet, the app paused,
  the job off, or a fetch that failed, with a Retry.
- Desktop App: Upload, Market and Ask open with a strip that says what the job is doing now and the last line it
  wrote, with the time.
- Desktop App: the Overview reads as a thread of what the app did, oldest at the top and the newest step
  highlighted, under a one-line status and a four-cell strip for Upload, Market prices, /ask and the addon.
- Desktop App: Characters with no data draws the profile's outline (money river, week, roster) under the reason it
  is empty. With data, the selected character's gold, gear slots and money by category sit on the page; the drawer
  keeps history and sharing.

### Changed
- Desktop App: the look is that of a developer tool: neutral near-black surfaces, hairline rules, a 13 px type scale
  with 14 px prose, tighter rows and controls, and a narrower sidebar. The lime accent and the mark stay. Light mode
  moves to neutral greys too.

## [desktop-v0.1.16] - 2026-11-03

### Changed
- Desktop App: the app is called Everloot in its window, tray, notifications and dialogs. After this update, the Start
  menu, the desktop shortcut and Apps say Everloot too.
- Desktop App: an update has one small round button beside Settings instead of a second bar above it. It opens what
  changed, fills a ring while the update downloads, and turns into a restart button once it is ready. The restart
  dialog carries the Everloot mark.

## [desktop-v0.1.15] - 2026-11-02

### Added
- Desktop App: Settings has a "Data on this computer" section. It shows how much space the app's data folder takes
  and what uses it (backups, update downloads, chat, upload history, settings and keys), says what goes to
  everloot.app and what stays on your computer, and opens the folder. "Delete my local data" asks first, then empties
  the folder, which the command-line tool uses too, and starts the app over on its setup screen. Your game folder and
  `Everloot.lua` are not touched. The Overview tells you once if the folder passes 500 MB.

### Changed
- Desktop App: Restart to update asks in the app's own dialog instead of a Windows message box, and names the job it
  waits for. While an update downloads, the sidebar and the update panel show a progress bar with the percentage.
- Desktop App: your save file is read on a background thread, so logging out on a large save no longer freezes the
  app. The longest pause on a 14 MB test save went from about 300 ms to about 100 ms. If the background reader cannot
  start, the app reads the file as before and says so once on the Log page.
- Desktop App: the Upload page no longer reads each save file four more times after every write (about 1 s on a large
  save). It shows the same counts and errors as before.
- Desktop App: upload history keeps only the events still in each account's `Everloot.lua`, and cached lists not
  refreshed for a week are deleted, so the data folder stops growing the longer you play.

## [desktop-v0.1.14] - 2026-11-02

### Changed
- Desktop App: opening the Overview or the Market page no longer reads every save file again to suggest your
  characters' realms. The suggestions come from the read the app already makes when the file changes (about 165 ms
  to under 1 ms per open on a large test save).
- Desktop App: the Characters page and the chat's lookup of your characters work the same way (about 170 to 2 ms on
  a large test save). The last seven days, the 30-day chart and the latest receipts still count up to the moment you
  open the page.

## [desktop-v0.1.13] - 2026-11-01

### Fixed
- Desktop App and companion: after an upload, the character-link step skips a save file that has no link rows instead
  of parsing it a second time, so a logout is back to two full parses of the save (the heavy synthetic save's longest
  pause drops from about 620 to 380 ms in the quick benchmark).
- Desktop App: the tray menu is replaced only when one of its lines changes, not on every status update (each percent
  of an update download was one), so a menu the player has open is not swapped out under them.

## [desktop-v0.1.12] - 2026-11-01

### Added
- Desktop App: a new app release shows within the hour instead of the next day. The sidebar shows **Update to X**:
  one click downloads it and checks it against the release's checksum, and the next click restarts into it. The
  Overview offers the same, the tray item opens the update panel, and a notification says so once per version while
  the window is not in front. Where the app cannot install itself (macOS, Linux, the portable exe), the button opens
  the download. If the installer runs but the old version is still there at the next start, the app says so once
  instead of offering the same update again unexplained.

### Changed
- Desktop App: the Market page offers to follow your characters' realms (read from the save file on this computer)
  in one click, and the Overview does too while the game has no prices. Nothing is requested for those realms until
  you press Follow; then they are followed realms like any other, and No thanks keeps the offer away. The Overview says
  what `/ask` does and links to the Ask page.
- Desktop App: Settings and the README say that uninstalling keeps the data folder, with the account and model keys,
  chat and save backups in it, that the keys are plain files protected by the user account, and how to remove it all.
- Desktop App: a logout reads each save file once for its realms, scan ages and pending `/ask` questions, instead of
  once for each, which roughly halves the longest pause after a logout with a large save (722 to 391 ms on a 14 MB
  synthetic save, measured with the new `npm run bench`).

## [desktop-v0.1.11] - 2026-11-01

### Fixed
- Desktop App: the Addon page and the update notice offer the newest addon release, an Alpha included, which is
  what the download page serves. They offered 0.3.10, and installing it failed its checksum.
- Desktop App: WoW: Forever's `_forever_` folder is offered first when the app looks for the game. If the app reads
  another client's folder beside it, such as the closed beta, Overview and Settings offer **Use Forever** in one
  click, or **Keep this folder**. The app never switches on its own.
- Desktop App: an upload that ran out of retries tries again when the network comes back, without waiting for the
  next logout. Pause then Resume starts a fresh round of retries.
- Desktop App: the update check reads past GitHub's first page of releases, so a run of addon releases can no longer
  hide the newest app release.
- Desktop App: the installers that earlier in-app updates left in the data folder's `updates/` are deleted at start
  (about 110 MB each).
- Desktop App: "Start when I sign in" works from the portable exe; it registered a temporary folder before.
- Desktop App: Restore refuses while World of Warcraft is running, since the game would overwrite the restored file
  when it logs out. A damaged `settings.json` is moved aside instead of saved over, and Save names a field it
  refused instead of saying "Saved.".

### Added
- Desktop App: the setup screen says when the chosen game folder has no Everloot addon and offers to install it, with
  the same checksum check as the Addon page.

### Security
- Desktop App: the window grants no browser permission except writing to the clipboard, the main process answers
  only the app's own page, and the packaged app cannot be started as plain Node or with Node debugging flags.

## [desktop-v0.1.10] - 2026-10-31

### Fixed
- Desktop App: rechecks the newest release before downloading or restarting to update, so an older
  offer or downloaded installer does not require installing intermediate versions. If the release check
  fails, the app stays open and offers a retry instead of installing the stale version.

## [desktop-v0.1.9] - 2026-10-30

### Fixed
- A failed in-game `/ask` answer is shown once and stays queued. When the retry succeeds, its answer reaches the
  game instead of being dropped. Use addon 0.3.14 or later to keep retrying questions in the game.

## [desktop-v0.1.8] - 2026-10-30

### Added
- In-game `/ask` answers from the same evidence the site's chat uses: Everloot's own facts first, then the game
  files, then the 2023 wiki, each answer with its source and licence. Without an AI provider the answer is the first
  piece of evidence and its page.
- `/ask` follows up on the question before it: "what does he drop" after "where is Edwin VanCleef" (within 30
  minutes) finds VanCleef.
- `/ask` knows who is asking, for that answer only (with addon 0.3.13): "here" (or "aquí") is your zone and "my class"
  (or "mi clase") your class, and a model you set up is told your class, level and zone. Neither class nor level is
  kept.
- Price questions such as `/ask price 2589` are answered from the recorded market, with no AI provider needed; the
  realm you asked from fills in a missing one.
- Chat, Ask and Settings share one Assistant setup: search works with no key, and an optional model is set up in
  place, each provider linking to its own key page.
- A new home screen: a status headline, the app's jobs, recent activity and the latest changes in one place, and
  Settings grouped by what runs, the AI model, the game, startup, census and player pages.
- Talent plans handed to the addon keep their spend order.

### Changed
- A model writing an `/ask` answer names the zone first for "where" and "how do I get to" questions, and prefers
  players' observations and the game files over the 2023 wiki where they disagree.
- Chat without a model answers from the same evidence, and models are told what it gathers.
- Ollama suggests one small model, `qwen3:4b`, and says what running a model on your own computer means.

### Fixed
- Vendor money counts as income, as the addon and the website's ledger count it, so a character's week and
  categories agree with the site.
- Updates and uploads recover better: an addon install that can be recovered is kept, upload progress advances only
  on rows the site accepted, retries and updates are bounded, and installers are written safely.
- What you have contributed is kept across addon and Desktop App sessions.

## [desktop-v0.1.7] - 2026-10-24

### Added
- A Stop button ends the current chat request and any tool calls still to come. The question and text already
  received stay in the transcript, marked "Stopped", and a screen reader hears "Stopped".
- Chat shares the site's provider and model catalogue, reads model lists from the configured provider, and
  falls back to the catalogue when that provider cannot be reached.
- The prices file includes public drop rates beside market prices, refreshed at most once a day. With that
  file in the game, addon tooltips can show up to three sources under the usual three-install agreement rule.

### Changed
- The app keeps the settled-facts list beside its sent log, refreshes it once a day, skips rows that are already
  settled, and reports how many it skipped.

### Fixed
- A screen reader hears "Copied" or "Copy failed" after Copy. The button keeps its feedback for the full second
  and a half even when the thread redraws. Clear is disabled while an answer is being written.

### Security
- Update Electron to 44.9.1, including its compromised-certificate mitigation.
- Update the locked body-parser and fast-uri dependencies to their patched releases.

## [desktop-v0.1.6] - 2026-10-21

### Added
- The player pages can go with the uploads, on a switch in Settings: "Send the player pages with the
  uploads". It is off by default, so nothing changes until it is turned on, and the rows stay in
  `Everloot.lua` until then — the same rule the named data follows. The privacy policy and the data
  policy say so, in the words the switch uses.

## [desktop-v0.1.5] - 2026-10-20

### Added
- Sign in with everloot.app. The setup screen and Settings open everloot.app's new
  `/desktop/connect` page in the browser; after Battle.net sign-in and Connect, the app has its own key named
  "Everloot Desktop App". The key travels back to `127.0.0.1` sealed to a one-time key only that app holds
  (ECDH P-256, AES-GCM), so it is never in a URL in the clear, and the app never sees a password. Pasting a key
  still works. The setup screen also asks to agree to the Terms of Use and Privacy Policy before Start.

## [desktop-v0.1.4] - 2026-10-20

### Added
- Census switch. The setup screen has a census box, ticked by default, and Settings has a Census switch. With
  it on, census rows (race, class, level and faction, never names) go out with the uploads after logout; with
  it off they wait for the upload page. A setup finished before this keeps it off.
- Saved talent builds reach the game. With an account key that has the "Read my saved builds" permission, the
  app writes your builds from everloot.app into the `EverlootBuilds` slot addon after sign-in, on Sync builds
  and every 15 minutes. The key goes only to the site it was signed in on, and uploads never carry it.

### Fixed
- The account panel links to the keys page (`/docs/api/keys`) instead of the old `/connect` page.
- The builds sync stays quiet when a key is refused, and sends the key only to the site it was signed in on.

## [desktop-v0.1.3] - 2026-10-20

### Fixed
- Browse for the game folder now lands on the product folder. Picking `World of Warcraft` itself chose the
  folder one level above the one that holds `WTF`, so the app found no account files; it now takes the product
  folder with Everloot data (`_classic_era_`, `_anniversary_` and the rest). Picking `WTF` or `Interface`
  steps back up to the product folder too.

## [desktop-v0.1.2] - 2026-10-20

### Fixed
- A nightly addon build (such as 0.3.4-nightly) counts as newer than the release before it. The Addon page and
  the Overview used to offer the older release as an update, and the app sent a "newer addon" notice, so one
  click put back a build without the nightly's features. The page now says the nightly is newer than the latest
  release; putting the release back is the small repair link.

## [desktop-v0.1.1] - 2026-10-20

Everloot Desktop App 0.1.1. From this version, Windows installs download the next update inside the app and
install it on restart. Updating from 0.1.0 is one manual download.

### Added
- An account row at the top of the sidebar footer. Signing in means pasting a free key made on
  everloot.app after Battle.net sign-in; the app checks it with the site and keeps it in a file in the data
  folder. Chat and the in-game `/ask` send it to the site's public MCP server, so their requests count against
  the account instead of the internet address. Uploads and price refreshes never carry it. `/ask` no longer
  needs a private token file: without one it answers from the public server, like Chat.
- On a Windows install, the update downloads inside the app, is checked against the release's
  SHA256SUMS, and installs on restart: a Restart to update button appears in the footer and asks first, waits
  for a running upload, then runs the installer silently and opens the app again. A bug button beside Settings
  opens GitHub's bug form with the app version and its diagnostics filled in (user folder hidden, never the
  token), or copies them. The Addon page says Up to date instead of offering Reinstall as the main button;
  reinstalling is a small repair link.
- Chat answers appear as the model writes them, with the tool it is running shown while
  it looks something up (Anthropic and OpenAI-compatible providers; a server that does not stream
  still answers in one piece). Each answer has a Copy button.
- A model menu under the Chat box, as in other chat apps. It lists the models of every
  provider saved on the page (one key each for Anthropic, OpenRouter, OpenCode Zen, a custom server, plus
  Ollama), and picking one switches Chat and the in-game `/ask`. Keys can be added, replaced or removed one
  provider at a time. When search alone finds nothing, the answer says a model would read the question and
  offers to add one.
- Settings is pinned at the bottom of the sidebar and holds everything the app can be set to: what
  runs (upload, market prices, in-game `/ask`), the AI model keys, the game folder, startup and the app itself.
  The site's tools are no longer shown inside the window; the sidebar links to the database, talent calculator,
  raid builder and auction prices on everloot.app, which open in the browser. The world map and lore archive
  links are gone; Chat answers those questions.
- The Market page looks up an item's price in the prices file the game reads: paste an item link from game
  chat or type its id, and it shows each realm's community value, minimum, historical price and units up, with
  a link to the item's history on everloot.app.
- When a newer release is out, an arrow button sits beside Settings. It opens a panel with the
  new version, its release date, what the release lists as changed (the first eight, then a link to the rest
  on GitHub) and a Download button for this system's installer. Escape or Later closes it.

### Fixed
- An `Everloot.lua` written after the app started (the first logout, a second account) is
  found within 30 seconds and uploaded; before, the app kept saying there was no file until it was
  restarted. Resuming after Pause catches up on a logout that was skipped. A failed upload or `/ask`
  run is tried again after 1, 5 and 15 minutes. On Linux and macOS the file watch is armed again after
  the game replaces the file at logout, so later logouts are not missed.
- Pages keep an open drawer, the focus and what you are typing when the app refreshes them. The Characters
  week bars draw again (the page's security rules had blocked their heights), and a setting the app could not
  save shows why and switches back.
- Network calls time out instead of hanging, backups skip account files that did not change, and the app
  no longer holds up a Windows sign-out.

## [desktop-v0.1.0] - 2026-10-19

The first Everloot Desktop App release. Tagged `desktop-v0.1.0`; the desktop app has its own
version line, separate from the addon. Builds are not code-signed yet.

### Added
- **Everloot Desktop App** (`desktop/`): the companion as a tray app with a sidebar window. First run
  shows what leaves the computer and finds the game folder; then it uploads after every logout,
  refreshes market prices after each upload and hourly, and answers `/ask` when turned on. Pages
  for each thing to manage: what each account file holds, realm picks for the prices file (your
  scans plus the realms you follow), the `/ask` setup and recent answers, addon install and update
  checked against the release's `SHA256SUMS`, the change tracker, the log, a chat over Everloot's
  MCP tools with sources (a tool loop on the player's own key: Anthropic, OpenRouter, OpenCode Zen's
  zero-retention free models, a local Ollama or any OpenAI-compatible server, picked on the page and
  shared with the in-game `/ask`; plain sourced search without one; three local tools let the model
  read the player's own characters, scan ages and the app's own job status, sourced as this
  computer; starter questions on an empty thread and an "ask why" link from a failed job), a
  local characters view (gold history, gear, progress), and the site's tools embedded. A dated
  backup of each account file after every upload, with restore; a tray reminder when a realm's
  scan is older than a day; the window remembers its place. Electron, built on
  `companion/src`, same data folder as the command line. Tagged `desktop-vX.Y.Z`; the first
  release is not code-signed.

## [0.3.4] - 2026-10-20

### Added
- Site: the player pages' disclosure text: the privacy policy, the terms, the data policy, the methodology page and the addon page now say what the player pages collect, that the pages are unverified information reported by other players, how long a row is kept, and how a character is hidden. It goes live with the switch, not before.
- Site: an item's page shows its Source (Drop, Vendor, Crafted, Quest, Object) in the quick facts, each linking to its tab, from the same 3-install index as the item lists. Items nobody has reported show no row.
- Site: database pages for achievements, factions, titles and quest chains (`/database/achievements`,
  `/database/factions`, `/database/titles`, `/database/quest-chains`), with lists you can filter and sort, a page for each entry, and entries in the hub, sitemap and search. An entry
  shows only once three players report it the same way; until then each list says so.
- Addon, protocol and database: NPC lists gain Type and Rank columns and filters (creature type and rank as the game shows them on target), and quest lists gain Category, Side and Group columns, with Category and Side filters. The addon now records a quest when you accept it: title, level, the quest log header, suggested group size and tag, the giver, and your faction (Alliance or Horde, no character name). Every value is public only after 3 installs agree; a side needs 3 installs on that faction and none on the other. Older addons keep working. Needs an addon release to start collecting; the quest-log calls have not been tried in the Forever client yet.
- Player pages, off by default: search a WoW: Forever character by name and open a page with its race, class, level, guild and the day it was last seen, with a hide link on every page that needs no account. Nothing is collected or shown until `EVERLOOT_PLAYER_PAGES=1` is set on the site and a player turns on `/everloot players on` in an addon release that includes it; the design and the open legal questions are in `docs/design/specs/2026-10-20-player-pages-design.md`.
- Site: a game version label in the header ("Beta · 1.60.1") with a menu of Live (at launch), PTR (none running) and Beta, read from one list in `web/src/lib/game-version.ts`; a test checks every game-data layer names the current build. The build is also named on `/methodology`.
- Site: `/docs`, one documentation area for players and developers: Overview, Guides, API Reference, MCP and
  Cookbook tabs, a grouped sidebar, "On this page", "Copy page" as Markdown, and a page per API endpoint and
  per MCP tool generated from the protocol, with cURL, JavaScript and Python examples. "Docs" replaces "Open data"
  in the header, and docs pages are in search, the sitemap and `llms.txt`. `/connect` now redirects to `/docs`, and its old
  `#anchors` land on the matching docs page.
- Addon: gold per hour. `/everloot gph start` opens a small window and counts your own looted items, looted
  money, quest money and vendor sales while the session runs (pause, resume, stop, reset; a reload pauses the
  clock). Items are valued from the Everloot market value, else your own last scan, else the vendor price,
  each marked with its source, with the 5% auction cut on market and scan values unless you turn it off. The
  last 50 sessions stay in your SavedVariables file for the Desktop App; they are never uploaded.
- Addon: each auction scan records your faction and which house it read (Alliance, Horde, or Neutral for a
  goblin house). At the auction house, when a scan can run, a "Scan prices for Everloot" prompt starts one
  with a click, once per visit; `/everloot scanprompt off` hides it. With scans off, the first visit
  prints how to opt in.
- Market: scans that name their house also build that house's own market values, next to the realm-wide
  ones. `GET /api/market/prices?realm=<realm>&house=horde` serves them, and the realm list says which houses
  have values. Older scans and readers keep the realm-wide view.
- Accounts: `/sign-in`, `/sign-up` and `/reset-password` pages, and an `/account` page with your profile,
  sign-in methods and API keys. Under `EVERLOOT_AUTH_V2`, with `RESEND_API_KEY` and `EMAIL_FROM` set,
  anyone can make an account with an email and password; the email has to be confirmed before the first
  sign-in. Without them Battle.net stays the only sign-in. The header's Sign in now opens `/sign-in`.
- Site: embeddable tooltips. Any site can load `https://everloot.app/tooltips.js` so links to Everloot item, NPC, quest and object pages show a hover card (keyboard, touch, no cookies, no tracking), fed by the cached `GET /api/tooltip/<type>/<id>`; see `/connect#tooltips`.
- Site: the world map is now a Leaflet map that fills the screen: click a zone to zoom to it, search for a zone or NPC, flight masters and flight paths from the game files, coordinates on hover with a copyable `/way` line, a bottom card for a tapped pin, and an address that keeps your view; `/map?zone=<id>` opens that zone.
- One search on everloot.app: the header box and `/search` find items, NPCs, quests, zones, lore pages and
  tools by name or id, grouped by type with an exact id or name first. Drop, reward, giver and vendor lists
  show names and icons instead of "Item 1234", NPC, item and quest pages show a Lore section when the lore
  archive has a page of the same name, and those lore pages link back to the database.
- Addon: `/everloot price <item>` prints an item's price in chat, anywhere in the world: a shift-clicked
  link, an item id, or the name of an item the client has seen. It shows the same lines as the tooltip (community
  market value, minimum, historical, units up, reporters, how fresh the file is, and your own last scan) and
  links the full history on everloot.app. Nothing is fetched in game; the prices come from the file the
  Desktop App or companion writes.
- Battle.net sign-in can run on Better Auth behind `EVERLOOT_AUTH_V2`. Existing accounts and API keys
  carry over. No provider tokens, IP addresses or user agents are stored. With the flag off, sign-in
  behaves as before.
- Census in the addon, off until `/everloot census on`. It records the race, class, level and faction of
  your own characters and of players you target, mouse over or group with: one row per character per UTC
  day, at most 2,000 rows of each kind. It never reads another player's name, guild, gear or position.
  `/everloot census off` deletes every census row. The rows go only from the upload page, which counts
  them first; the companion keeps them. `/everloot selftest` prints your race token.
- Census intake: two kinds, `census_self` (your own characters) and `census_seen` (players you target, mouse
  over or group with), holding race, class, level and faction, plus the realm name for your own characters.
  The site replaces each character's GUID with a keyed hash (`EVERLOOT_CHARACTER_KEY`) and keeps only the
  server id from it before anything is stored, and rewrites the event id so nothing from the GUID survives.
  Without the key, census rows are dropped and the rest of the upload is kept. Census rows are kept out of
  the public corpus; only counts will be shown, from 10 characters and 3 installs. The data policy and
  `/privacy` say so. The upload page may send a character's row for the day again with a higher level;
  `mergeCensusRows` (`kb/src/census-rows.ts`) keeps the copy with the latest time, then the higher level,
  and never treats a repeat as a conflict. One install counts at most 500 players seen and 50 own characters
  per UTC day across all of its uploads, at intake and in that fold. Rows dated more than a day ahead or 30 days
  back of the server clock are refused, each row keeps the keyed address hash of its sender (never the address)
  so a count can ask for distinct addresses as well as installs, the key must be 32 characters or more, and
  `uploadStore.loadCensus()` reads the stored keyed rows back for the summary. The addon module and the `/census` page come in later steps.
- Site: zone pages at `/database/zones`, one for every released zone, with its map, the dungeons and raids
  entered there, and the NPCs, vendors and quests players have confirmed in it. Zone links in the database
  now open the zone page instead of the map.
- Site: the item lists have a Source column and a `src` filter (Drop, Vendor, Crafted, Quest reward, Container or object),
  from what players reported: drops, vendor offers, recipes and quest rewards, each once 3 installs agree.

### Changed
- The upload record contract moved from `web/src/lib/intake.ts` into one package, `packages/protocol`
  (`@everloot/protocol`), that the site, the knowledge base and the companion install. Uploads now carry
  `protocol`, the contract version; the server accepts the current major and the previous one. The
  addon's contract tests validate the rows it writes against the package's JSON Schema files. The
  addon's Lua comments still name the old file; they change with the next addon release.
- The package also holds the licence and credit line, the JSON API's response shapes with a route
  catalogue, and the MCP server's tool table (22 tools). The server registers its tools from that table,
  the connect page and `llms.txt` list from it, and each API route's test parses a real response with the
  protocol's schema, so none of the three can drift from the others.
- `/connect` gained a reference of every MCP tool with its arguments and of every JSON endpoint with its
  parameters and responses, rendered from the protocol, plus paging examples in JavaScript and Python. The
  site serves `/api/openapi.json` (OpenAPI 3.1, assembled from the same catalogue) and the protocol's JSON
  Schema files under `/schema/`. `llms.txt` lists both.
- A 23rd MCP tool, `answer_sources`: the evidence behind a question, observed facts first (with install
  counts), then curated facts and the 2023 wiki, every piece with its source URL, licence and date, plus
  search links on other sites (links only). Structured output from the start.
- Two talent tools on the MCP server, answered from the same catalogs and rules as the calculator:
  `talent_tree` (one class's trees from the game files, every node with its talents, ranks, position,
  prerequisites and row gate, with the build) and `talent_plan` (a share code or calculator link read
  against the trees: talents, points per tree, the lowest level, and every problem in plain words).
  The knowledge base now typechecks with bundler resolution so it can import the site's talent modules.
- Structured output for `item_categories`, `ecosystem_projects` and `everloot_plan`, the three tools that
  read no uploads: the same cases as the text (a tree, one item's path, a filtered list with its total;
  a board's ranked rows with GitHub facts flattened, or not connected; every tracker row with its proof).
- Structured output for the five page tools (`item_page`, `npc_page`, `quest_page`, `vendor_page`,
  `object_page`): the same page object the text is written from, under one envelope for answers built on
  uploads (`connected`, `dataAsOf`, `reason`). With no corpus read the page is absent, not empty.
- Structured output for `auction_history`, `collection_gap` and `guild_board`, the same result objects
  their text is written from, under the same envelope.
- Structured output for `profession_path`, `recipe_thresholds`, `entity_relations`, `completion_progress`
  and `market_value`: the path, the ranges with each cost as numbers, the edges the text lists, one
  install's progress, and the market value with its history, under the same envelope.
- Structured output for `gold_ledger` (one ledger per install, never merged, unrecorded as null) and
  `world_map_near` (entrances and pins with distances, or the refused query with its reason). Both
  formatters now write their text from a result object, so every one of the 25 tools answers with
  structured content beside its text.
- Every MCP tool answers a plain `GET /api/tools/{tool}` too, for developers without an MCP client: the
  tool's arguments as query parameters, read with the tool's own schema after the text-to-number coercion a
  URL needs; the answer is the same structured content and the same text an MCP client gets, from the same
  handlers, release and store. A wrong argument is a 400 that names it, an unknown tool a 404 that lists
  them. In the route catalogue, OpenAPI, the `/connect` reference and `llms.txt`.
- The bulk export: `npm run export-bulk` in `web/` writes the published data as files, one NDJSON
  file per dataset (public corpus, drop rates and measured zeros, relations, items) and an `index.json`
  (`bulkIndex` in the protocol) listing each file's rows, bytes, SHA-256, data class and the API response
  whose rows it holds. Rows come through the API's own loaders, so a file can never hold a row the API
  would not. `scripts/upload-bulk.mjs` uploads a folder create-only, index last, and points `latest.json`
  at it. `/connect` and `llms.txt` link the export once `NEXT_PUBLIC_BULK_URL` is set (docs/RELEASING.md).
- The MCP server's implementation info carries a title, a one-line description and the site's icon (64 and
  512 px), so clients that draw a server list show Everloot by name and picture. `/connect` shows a curl
  call of `/api/tools/get_by_name` beside the MCP one.
- `/census` and the MCP tool `population`: who plays what, from the census rows of players who turn it on.
  Each character counts once (the latest report per character key, across both kinds and every install), in
  two windows (the last 7 days and since launch) with a daily trend. A count shows only at 10 characters
  reported by 3 installs, and every count is rounded to the nearest 5 so a hidden one can't be recovered by
  subtraction. Until a window gets there it says it is still collecting, which is the state at launch.
  `/methodology` states the rules. Reads `census_self` and `census_seen` once intake accepts them.
- `/api/items/categories` joins the protocol's route catalogue with its response shape, so it appears in
  `/api/openapi.json`, the endpoint reference on `/connect` and `/schema/api/itemCategoriesResponse.json`,
  and its route test parses a real body with the shape. The endpoint itself is unchanged.
- Completions on the MCP server (`completion/complete`): a client typing the `what_changed` prompt's game
  or the class in `everloot://talents/{class}` is offered the values the protocol knows, by prefix. The
  nine class resources are now listed under `resources/list` beside the three static ones, so a client
  that browses resources finds every class's trees without knowing the slugs.
- `search` and `fetch` on the MCP server, the two tools ChatGPT's connectors, deep research and company
  knowledge call by name, after OpenAI's contract: results with an id, a title and a URL to cite, then one
  record whole with its source, licence and date as metadata. A lore page's URL is its page on the site;
  any other record points at its source. Both answer as structured content with the same JSON as text.
- Resource templates on the MCP server: `everloot://item/{id}`, `npc`, `quest`, `vendor`, `object` and
  `talents/{class}` read as the same JSON the matching tool returns as structured content, so a client that
  prefers resources to tool calls gets the same page. A variable the tool refuses is an error in words.
- The MCP server's first prompts, commands a client offers and fills: `answer_with_sources` (a question,
  answered from `answer_sources` with a source on every piece), `review_talent_plan` (a share code, read
  with `talent_plan` and `talent_tree`) and `what_changed` (`recent_changes`, newest first, excerpts
  only). Listed on `/connect`, in `llms.txt` and in `/schema/mcp/prompts.json`.
- The tool reference on `/connect` shows each tool's answer: the top-level fields of its structured
  content with types and meanings, from the same schema the server validates against.
- The protocol's publish path: `protocol-publish.yml` publishes `@everloot/protocol` to npm with
  provenance on a `protocol-v<version>` tag, after checking the tag, `package.json` and the changelog
  agree; and `scripts/check-semver.ts` holds every pull request to the package's semver rule by comparing
  the committed `schema/` with the latest published tarball (it passes with a notice until the first
  publish). The steps are in `docs/RELEASING.md`, "Protocol".
- The MCP server's first resources, documents an assistant reads whole: `everloot://builds` (the build the
  game-file facts come from and the build registry, JSON), `everloot://methodology` (how uploads become
  facts) and `everloot://data-policy` (the policy in short, with the link to the full one). The two texts
  are held to the methodology page and `docs/DATA_POLICY.md` by tests. Listed on `/connect`, in `llms.txt`
  and in `/schema/mcp/resources.json`.
- Four MCP tools (`search_knowledge`, `get_entity`, `get_by_name`, `recent_changes`) declare an output schema
  and answer with structured content beside the text, so a client can read hits and timeline entries as
  objects instead of parsing prose. The schema files and `/connect` show which tools do.
- `scripts/upload-bulk.mjs` refuses a folder whose `index.json` or any data file carries what looks like a
  machine's own filesystem path (a Windows drive path, `/Users/`, `/home/` or `AppData`) before anything is
  sent, like the sha256 check, so a bug in the export cannot publish a local path alongside the data.
- The header menu brightens to the site's green on hover instead of the body text colour.

### Fixed
- Addon: `/everloot selftest` printed the failure text on two passing lines ("PASS C_Traits exists: no C_Traits
  table: talents cannot be read"). Both now say "present".

## [0.3.3] - 2026-10-18

### Added
- A **completion tracker** module for achievements, reputation, titles and quest chains. It is off until
  `/everloot completion on` (`/everloot completion` reads now, `/everloot completion off` deletes every
  row it wrote). It reads with the calls Forever's own windows use (the achievement globals the Legacy
  Challenges window calls, `C_Reputation`, the title functions, `C_QuestLog.GetAllCompletedQuestIDs`,
  `C_QuestLine`), in chunks across frames, waits out combat and never acts: no tracking, no expanding
  headers, no window changes. A missing call records nothing for that part and `/everloot status` names it.
- Eight intake kinds. Catalog rows (`achievement_catalog`, `reputation_catalog`, `title_catalog`,
  `quest_chain_catalog`) are game facts with no player data, listed on the site after 3 reporters (distinct
  upload addresses) report the same entry. Owned rows (`achievement_owned`, `reputation_owned`, `title_owned`, `quest_owned`) are one
  character's progress under an opaque key, not the name. They are named data in the collection sharing
  category, like `collection_owned`. A changed achievement or standing replaces its earlier row, so the
  file does not grow with each point of reputation, and the module's rows have hard caps reported in
  `/everloot status`. None of the eight kinds is in the public corpus: the site folds them into a separate
  completion rollup, so pages that do not show completion never read them.
- `/tools/collections` shows, per character, what is done and what is closest to done (achievements with
  the most criteria met, reputations nearest the next standing, quest chains with the fewest quests left),
  with an empty state that says when the data is unrecorded rather than zero.
- MCP tool `completion_progress`, read-only, taking an install id and an optional character key.
- [`docs/2026-10-19-addon-0.3.3-beta-checklist.md`](docs/2026-10-19-addon-0.3.3-beta-checklist.md): the
  calls confirmed in the build's own files, and the in-client check to run.

Forever opens achievements as Legacy Challenges, so the catalog is the list the game gives those calls.
The module has passed the automated tests against a mock of the documented calls; it has not run in the
Forever client.

## [0.3.2] - 2026-10-17

### Fixed
- Recipes now read from Forever's own profession window (`C_TradeSkillUI`). The old trade-skill and
  craft calls the addon used are not in the client's API documentation for build 1.60.1.70450, so no
  `recipe_observed` rows could be written. Each row keeps its shape: profession, rank, recipe, colour,
  product item and reagents. The product and reagents come from the recipe schematic; a reagent slot
  that accepts several items is written without reagents instead of a guess. The read is chunked across
  frames and debounced.
- Trainer rows read the trainer window's values in the order Forever returns them. The old addon read
  the texture as a category, and now also skips the window's "next profession step" row.
- Auction buyouts and commodity purchases are read with `C_AuctionHouse` (the item bid at its buyout,
  and the total the house quoted for a commodity), watched from the player's own click and never called.
  The old `GetAuctionItemInfo` and `PlaceAuctionBid` path stays for older clients.
- A pending buyout is dropped after 5 seconds, on `AUCTION_HOUSE_SHOW_ERROR`, on
  `COMMODITY_PURCHASE_FAILED` and on `COMMODITY_PRICE_UNAVAILABLE`, so a rejected bid cannot later
  label a same-sized money change (a repair) as a purchase. Ranks above 500 are not written.
- `/everloot status` names any call this client lacks and says the module records nothing, and reports
  what the last profession window held.

### Added
- [`docs/2026-10-18-addon-0.3.2-beta-checklist.md`](docs/2026-10-18-addon-0.3.2-beta-checklist.md): the
  calls confirmed in the build's own files, and the in-client check to run.

The profession and purchase paths have passed the automated tests against a mock of the documented API;
they have not run in the Forever client. This release also contains everything in 0.3.1.

## [0.3.1] - 2026-10-17

### Fixed
- The TOC declared interface 70058, an old build number, so the client listed the addon as out of
  date. It now declares 16001, derived from build 1.60.1. The companion's `EverlootAnswers` addon
  declares the same number.

## [0.3.0] - 2026-10-17

### Added
- An **Everloot scan** button on the auction house, or `/everloot scan`, reads the full auction
  listing with `C_AuctionHouse.ReplicateItems()`. It runs only when you click, with the auction house
  open, at most once every 15 minutes, and never buys, bids or posts. The result is summarised per
  item and stored as `auction_snapshot` records. The last three scans per realm are kept.
- Item tooltips show your own latest scan and the community prices the companion wrote. The tooltip
  shows the date the prices were fetched and marks them stale after two days.
- The companion's `prices --game` (and `watch --game`) writes the checksummed `EverlootPrices` addon
  the tooltips read, after the next `/reload`.
- `auction_snapshot` records are accepted by the upload intake. They stay out of the public corpus.

### Fixed
- A scan that gets no answer from the game within 30 seconds clears itself and gives the cooldown
  back. Closing the auction house while waiting does the same.

This release also contains everything in 0.2.8. It has passed the automated tests; the in-client
checks are still open.

## [0.2.8] - 2026-10-17

### Added
- `/everloot raid` lists the raid buffs missing in each group of your current group. It is display
  only and records nothing.
- `/everloot raid code` prints a link that opens your raid in the site's raid builder.

### Changed
- The raid builder's buff rules come from a committed file generated from our own game-file
  extract for the current beta build, instead of a hand-written table.

This release also contains everything in 0.2.7.

## [0.2.7] - 2026-10-17

### Added
- Talents module: reads your build through `C_Traits` and `C_ClassTalents` for the active spec
  group, and the second one once dual spec is unlocked. A row is saved only when the build changes.
  Talent rows are not in the public corpus.
- `/everloot selftest` checks each talent API and whether the loadout export and import functions
  exist, and writes the result to chat and the saved variables file.
- `/everloot plan <share code>` shows the next point to spend and where your build differs from a
  plan made in the site's talent calculator. It never spends a point, clicks or imports a loadout.

## [0.2.6] - 2026-10-16

### Added
- An opt-in list of your installed addons (`/everloot addons on`). It leaves the addon only from the
  upload page, after the preview. `/everloot addons off` stops it and deletes the recorded rows.
- The bounds of each zone you enter, recorded as a position, for the world map.
- The game client build is stored with every upload.

## [0.2.5] - 2026-10-10

### Added
- Trainer rows: the required skill rank and cost of each recipe a trainer offers
  (`trainer_seen`), read when the trainer window opens.

## [0.2.4] - 2026-10-10

### Added
- Auction sales taken from the mailbox are recorded in the gold ledger, net of the auction house's
  cut. The buyer's name is never read.
- Buyouts you pay are recorded as auction purchases. Plain bids are not, since they can be refunded.
- Postage for letters the server confirmed sent. The recipient and text are not read.

## [0.2.3] - 2026-10-10

### Added
- Recipe colour observations: one row per profession, recipe, skill rank and colour as the
  profession window shows them (`recipe_observed`). The site infers difficulty ranges from them once
  three installs agree.

## [0.2.2] - 2026-10-09

### Added
- `/ask <question>` stores your question. The companion answers it and the answer shows in chat
  after `/reload`, with its source, once its checksum verifies.
- Quest rewards, vendor sales and flight costs in the gold ledger.
- `/everloot auctions on|off` to switch auction capture in game (it applies after `/reload`).

### Fixed
- Auction rows stored a whole stack's buyout as one item's price. Rows now carry the stack count
  and a per-unit price, and bid-only listings are skipped instead of being saved as free.

## [0.2.1] - 2026-10-08

### Fixed
- Collection repairs in the open-world and guild modules. This is the first addon zip built by
  `scripts/package-addon.py`.

## [Site and knowledge base milestones]

Dated by the pull request or commit that landed them.

### 2026-10-17
- Forever market (#15): scans players start are folded into daily prices. A day is published once
  three reporters agree, and a thin or outlying day is labelled or trimmed instead of averaged in.
  `/tools/auctions` shows a realm table and an item view with a 60-day chart, `/api/market/prices`
  serves the prices without install ids, and the `market_value` MCP tool brings the server to 16 tools.
- Build watch (#34): a scheduled workflow notices a new WoW: Forever build within about half an hour,
  regenerates the talent, raid and map data with the site's own generators, and opens a reviewed pull
  request titled `data(game-data): build <version>` with a list of what changed. Nothing merges itself.
  See `docs/BUILD_WATCH.md`.
- Talent calculator at `/tools/talents` (#27), reading our own catalog extracted from the game
  files (#30).
- Raid group builder at `/tools/raid` (#32).
- World map at `/map`, drawn from zone and entrance positions in the game files (#28).
- Blizzard change tracker at `/changes` with an RSS feed, and the `recent_changes` MCP tool (#37).
- Addon leaderboard at `/addons/popular` (#22) and addon profile pages at `/addons/<name>` (#26).
  Counts, titles and dates appear only when three installs report them.
- `/connect`: how to use the open data from an AI assistant or your own code (#31).
- Opt-in analytics with consent categories (#33).
- Data policy extended to game-file data: talents, the raid buff table and the map (#14, #29, #30).
- CI rejects AI tool credits in commits and pull request descriptions (#38).
- Lore pages are cached instead of running a function per view (#35).

### 2026-10-16
- Open-sourced under AGPL-3.0-only, with the data under CC BY-SA 4.0: contributing guide, code of
  conduct, security policy, issue forms, DCO sign-off check, secret and private-path guards,
  third-party notices, a provenance ledger of every source, and the data and no-spoiler policy.
- New visual identity: colour tokens for light and dark, Geist, outline pill buttons, bracket
  navigation.
- Addons hub and Polestar pages.
- Public corpus no longer carries install ids.
- Client table snapshots and field-level diffs in the knowledge base tooling (#16), and a build
  registry from Blizzard's public version service (#13).

### 2026-10-15
- Lore archive: `/lore` pages, `/search`, browsing by type, letter and facet, a coverage page, and
  sitemaps, built from the Warcraft Wiki dump (CC BY-SA 4.0).

### 2026-10-10
- Public read-only MCP endpoint at `everloot.app/mcp` for AI assistants, rate limited.
- Recipe difficulty ranges (`recipe_thresholds` tool and profession page section), and profession
  paths that price reagents from per-unit auction scans.
- Generated social preview card.

### 2026-10-07 to 2026-10-09
- Replay-safe, resumable uploads with event identity and de-duplication.
- Guild authority, claim tokens, quotas and opt-out.
- Battle.net sign-in.
- Public MCP HTTP server with authentication, rate limiting and CORS.
- Public rollups that state a fact only when three installs agree, with opt-out and suppression.
- Pages show the age of the data.

### 2026-09-29 to 2026-10-04
- everloot.app live (2026-10-03). Upload page and intake contract, drop-rate rollups, database
  pages for items, NPCs, quests and vendors, profession and farming route pages, guild pages.
- Uploads stored in object storage with a Supabase index; pages read one corpus snapshot, extended
  every ten minutes.
- First MCP knowledge server over stdio (3 tools). The server now has 16.
- Knowledge base (`kb/`): lore import from the Warcraft Wiki dump, provenance on every row,
  publishable-only snapshots with a licence manifest.
