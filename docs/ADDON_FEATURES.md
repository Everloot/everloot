# Addon features

Every tool in the released Everloot add-on, with where a player opens it and the section of the
[CurseForge description](media/curseforge/description.html) that describes it. Built from
`addon/core.lua` (the `/everloot` commands), `addon/modules/options.lua` (the settings switches), the
Everloot window's tabs (`addon/modules/window.lua`) and [CHANGELOG.md](../CHANGELOG.md). It covers the
code in addon 0.3.36. Work that has not been released is left out until its release.

`python scripts/check_curseforge_listing.py` keeps this page and the description in step: every
`/everloot` command and every settings switch must be named here, every tool name in the table must
appear in the description, and every command a player uses must be named in the description too.

**Version** is the first addon release whose CHANGELOG section names the tool. "unconfirmed" means the
CHANGELOG did not settle it. **Desktop** says whether the tool needs the optional Everloot Desktop App:
"no" works from the add-on alone, "for community data" works alone and adds community prices, drop
rates or synced data when the app is installed, "yes" does nothing useful without it.

## Tools

| Tool | How to open it | Module | Version | Desktop | Listing section |
| --- | --- | --- | --- | --- | --- |
| Everloot window | Minimap button left-click, `/everloot window`; switch "Everloot window" | `window.lua` | 0.3.22 (rebuilt around tabs) | no | Get started |
| Minimap button | Minimap; switch "Minimap button" | `minimap.lua` | 0.3.11 | no | Minimap & travel |
| /everloot setup | `/everloot setup`, or Settings, Actions, **Run setup again**; asked once per install | `options.lua` | 0.3.24 | no | Get started |
| /everloot options | `/everloot options` (also `settings`, `config`), Esc > Options > AddOns > Everloot, minimap right-click, the window's Settings tab; its Actions page holds a button for every command that has no switch and its Commands page lists each command beside its control | `options.lua` | 0.3.7 | no | Get started |
| Report a problem | The Report a problem button on the Settings page and on the window's Home page, or `/everloot report` | `report.lua` | 0.3.39 | no | Get started |
| Home | Window tab Home | `window.lua` | 0.3.22 | no | Characters & guilds |
| Characters | Window tab Characters | `view_characters.lua` | 0.3.35 | for community data (dungeon progress) | Characters & guilds |
| Character Wealth | Window tab Characters, Wealth with “Your gold” on | `view_characters.lua`, `wealth.lua` | Unreleased | no | Characters & guilds |
| Guilds | Window tab Guilds | `view_guilds.lua` | 0.3.35 | for community data (public guild search) | Characters & guilds |
| Attunements | Window tab Attunements: a chooser of the tracked chains (what each unlocks, your progress, whether this character can start it), then a chain as a clickable graph of its steps with a pane for where the chosen step is and what to do, Set waypoint and Open map; the class chains too (Felsteed, Dreadsteed, Charger, Rhok’delar, Benediction, Mage’s Wand) | `attunements.lua`, `attunement_data.lua`, `view_attunements.lua` | 0.3.38 | no | Characters & guilds |
| Gold Overview | Window tab Gold, Overview | `view_gold.lua`, `ledger.lua`, `gold.lua`; switch "Your gold" | 0.3.22 | no | Gold & farming |
| Gold ledger | Window tab Gold, Ledger | `ledger.lua`, `gold.lua` | 0.2.2 | no | Gold & farming |
| Sales | Window tab Gold, Sales; a paid sale's receipt and tooltip compare it with the market low your scans saw that day | `ledger.lua`, `view_gold.lua`, `sales_history.lua` | 0.3.22 | no | Gold & farming |
| Gold per hour | `/everloot gph start`, `pause`, `stop`, `reset`, `show`, `hide`, `cut on`, `cut off`, `history`; window tab Gold, Session; farm helper window with your own ore and herb spots: `/everloot gph farm`, switch "Farm helper" (0.3.48); in that window, pick a zone to mine or pick herbs in, with suggested farms and your own gold per hour by zone, opened by the Farm helper button on the Session page too, an arrow to your next spot with its distance while a session runs, and marks for your spots on the world map and the minimap, with the switches "Farm marks on the world map", "Farm marks on the minimap", "Farm mark size" and "Farm mark opacity" (Unreleased) | `gph.lua`, `farm.lua`, `farm_arrow.lua`, `farm_marks.lua`, `farm_suggest.lua`, `gather_zones.lua` | 0.3.4 | for community data (item values) | Gold & farming |
| Lifetime gold statistics | Recorded with switch "Your gold" | `wealth.lua` | 0.3.30 | yes (private sync is the only way it leaves) | Gold & farming |
| Everloot tab | Auction house, Everloot tab (after the other addons' tabs, on the next row only past the screen's edge) or the **Everloot** button beside the window's close button, with or without scans; `/everloot scan`; `/everloot auctions on`, `off`; switch "Auction scans" holds back scanning only, the tab stays | `auctiontab.lua`, `auctions.lua` | 0.3.6 | no | Auction house |
| Prices from your searches | Auction house, any complete search in the Buy tab; rides the switch "Auction scans" | `auction_seen.lua`, `prices.lua` | 0.3.39 | no (local only, never uploaded) | Auction house |
| First-visit auction introduction | `/everloot scanprompt on`, `off`; switch "First-visit auction introduction" | `auctiontab.lua` | 0.3.4 | no | Auction house |
| Market treemap | Everloot tab, Market | `auctiontab.lua`, `auctionmarket.lua` | 0.3.35 | no | Auction house |
| Market table | Everloot tab, Market, Table; click an item for its history, with a seven-day heat map of what likely sold at this house from your own scans (an estimate, never the house's records) | `auctiontab.lua`, `auctionmarket.lua`, `sales_history.lua` | Unreleased | for shared prices | Auction house |
| My Auctions | Everloot tab, My Auctions | `auctiontab.lua`, `auctionmarket.lua` | 0.3.35 | no | Auction house |
| Deals | Everloot tab, Deals: Under market and Vendor lists; `/everloot deals`, `/everloot deals on`, `off`; switch "Deals" | `auctiontab.lua`, `auctionmarket.lua`, `deallists.lua` | unreleased (0.3.37 train) | for community data | Auction house |
| Sniper | Everloot tab, Sniper. Open a watched commodity in Buy to see the under-cap quantity and estimated cost in the Everloot price details. | `auctiontab.lua`, `auctionmarket.lua` | 0.3.35 | no | Auction house |
| Lowest buyout | Price card beside the selected item in Blizzard's Buy tab | `auctiontab.lua`, `auctionmarket.lua` | 0.3.35 | no | Auction house |
| Price lookup | Everloot tab, Price lookup; `/everloot price <item>` | `auctiontab.lua`, `prices.lua` | 0.3.4 (chat), 0.3.25 (tab) | for community data | Auction house |
| Shopping lists | Everloot tab, Shopping list; Open in Buy | `shopping.lua`, `auctiontab.lua` | 0.3.23 | no | Auction house |
| Vendor check when you sell | Blizzard Sell tab, under Post, with a warning when your price is far below normal (0.3.48); switch "Vendor check when you sell" | `sellcheck.lua` | 0.3.25 | for community data | Auction house |
| Posting presets | Blizzard Sell tab, Presets beside Post | `sell_presets.lua`, `sellcheck.lua` | Unreleased | for shared price comparisons | Auction house |
| Suggested Sell price | Blizzard Sell tab, the price box when the house lists none of the item, by its own answer or by a search you made here in the last ten minutes; switch "Suggested price when nothing is listed" | `sellcheck.lua` | 0.3.38 | for community data | Auction house |
| Vendor these | Auction house, Everloot tab, Vendor these; a button under the merchant window; switch "Sell low-value items at merchants" | `sellcheck.lua`, `auctiontab.lua` | 0.3.38 | for community data | Auction house |
| Crafting costs | Window tab Professions, Crafting costs | `view_professions.lua`, `crafting.lua` | 0.3.23 | for community data | Crafting costs |
| Profit in the profession window | The game's profession window, the Everloot tab under its profession tabs (or **Profit** in its header) for the compact list; with no profession selected it covers every profession the character knows, from the recipes recorded on this install; switch "Profit in the profession window" | `native_crafting.lua`, `native_recipes.lua`, `crafting.lua` | 0.3.31 | for community data | Crafting costs |
| Material goals | Add to shopping list in the profession window; Add materials | `crafting_plan.lua`, `shopping.lua` | 0.3.33 | no | Crafting costs |
| Scan price history | Profession window recipe Details | `crafting_history.lua` | 0.3.33 | no | Crafting costs |
| Other price sources | Prices button on the Crafting costs page and the profession window's Everloot list; Auctionator or TSM when installed | `crafting_sources.lua` | 0.3.33 | no | Crafting costs |
| Profession ranks and trainers | Window tab Professions | `view_professions.lua`, `professions.lua`; switch "Recipes and trainers" | 0.3.22 | no | Professions & leveling |
| Leveling route | Window tab Professions, Leveling | `view_profession_leveling.lua`, `profession_leveling.lua`, `profession_leveling_data.lua` | 0.3.35 | no | Professions & leveling |
| Class training | After a level-up, once combat ends; `/everloot training`, or Settings, Actions: **Open training**; switch "Class training after a level-up" | `class_training.lua` | Unreleased | no | Professions & leveling |
| Gathering spots | Window tab Professions, Gathering | `view_professions.lua` | 0.3.35 | no | Professions & leveling |
| Cooldown tracker | Below the minimap; the Cooldown tracker line at the top of the window's Professions page, or `/everloot tracker` | `cooldowns.lua`, `recipe_cooldown_data.lua` | 0.3.34 | no | Professions & leveling |
| Item tooltips | Hover an item; hold Shift over a stack for what the whole stack is worth at a vendor and at the auction house, and at the auction house what likely sold near its price this week from your scans; switches "Prices", "Vendor price in tooltips", "Your sale and purchase history", "Paid against lowest now", "Item sources", "Likely sales in tooltips", "Detail" | `prices.lua`, `drops.lua`, `ledger.lua`, `sales_history.lua` | 0.3.0 | for community data | Item tooltips & disenchanting |
| Disenchant estimate | Item tooltip; switch "Disenchant estimate" | `disenchant.lua`, `disenchant_data.lua` | 0.3.25 | for community data | Item tooltips & disenchanting |
| /everloot where | `/everloot where <item link, item id or NPC name>`, or Settings, Actions: the **Where is it** box | `core.lua` | 0.3.23 | no | Item tooltips & disenchanting |
| Bag check | `/everloot bagcheck` or `/everloot bagcheck bank`, or Settings, Actions: **Check bags** and **Check bank**; needs switch "Local inventory snapshots" | `inventory.lua` | 0.3.34 | no | See what you've collected |
| Local inventory snapshots | Switch "Local inventory snapshots" | `inventory.lua` | 0.3.34 | no | See what you've collected |
| Minimap button drawer | Hover the minimap button; `/everloot buttons on`, `off`; switch "Addon buttons in the Everloot button" | `drawer.lua` | 0.3.18 | no | Minimap & travel |
| Flight path tracker | Flight map tooltips and the bar while flying; `/everloot flight on`, `off`; switch "Flight path bar" | `flight.lua`, `flight_data.lua`, `flight_times.lua` | 0.3.26 | no | Minimap & travel |
| Talent and raid planners | `/everloot`, `/everloot planner talents`, `/everloot planner raid`, `/everloot plan <share code>`, `plan hide`, `plan clear`, `/everloot raid`, `/everloot raid code` | `planner.lua`, `plan.lua`, `talents.lua`, `raid.lua`, `raid_data.lua` | 0.2.7 (talents), 0.2.8 (raid) | no | Planners & everyday helpers |
| /everloot vendor | `/everloot vendor on`, `off`; switch "Sell greys and repair at merchants" | `conveniences.lua` | unconfirmed | no | Planners & everyday helpers |
| Collect all | `/everloot mail on`, `off`; switch "Collect all at the mailbox" | `conveniences.lua` | unconfirmed | no | Planners & everyday helpers |
| Disenchant Review | `/everloot disenchant`, or Settings, Actions: **Open review** | `disenchant_review.lua`, `disenchant.lua` | 0.3.36 | for community data | Planners & everyday helpers |
| Waylaid Crates | `/everloot crates`, or Settings, Actions: **Open crates** | `crates_window.lua`, `crates.lua` | 0.3.48 | for community data | Planners & everyday helpers |
| Shuffles | `/everloot shuffles`, or Settings, Actions: **Open shuffles** | `shuffles_window.lua`, `shuffles.lua` | 0.3.48 | for community data | Planners & everyday helpers |
| Target Range | `/everloot range on`, `off`, `move`, `reset`, `check [attack]`, `spell <name, link, ID or clear>`, `side left|right|top`; switch "Target Range", choices "Range dot on the nameplate" and "Range badge placement" | `target_range.lua` | 0.3.36 | no | Planners & everyday helpers |
| Dungeon recording | Switch "Dungeon recording"; the run prompt and minimap indicator open recording controls | `dungeon_recording.lua`, `window.lua`, `minimap.lua` | Unreleased | no | Planners & everyday helpers |
| World PvP history | Switch "World PvP history"; Characters, PvP | `world_pvp.lua`, `view_characters.lua` | Unreleased | no | See what you've collected |
| Action bar cooldown numbers | Switch "Action bar cooldown numbers" (the game's Show Numbers for Cooldowns setting) | `options.lua` | 0.3.36 | no | Planners & everyday helpers |
| /ask | `/ask <question>` or `/everloot ask <question>`, or Settings, Actions: the **Ask** box | `ask.lua` | 0.2.2 | yes | Planners & everyday helpers |
| Collection | Window tab Collection | `view_collection.lua`, `completion.lua`, `owned.lua`, `instance_data.lua` | 0.3.22 | for community data (quest catalog) | See what you've collected |
| Completion tracker | `/everloot completion on`, `off`, `/everloot completion` to read now; switch "Completion tracker" | `completion.lua`, `owned.lua` | 0.3.3 | no | See what you've collected |
| Boss kills | Recorded with the completion tracker for a linked character | `boss_kills.lua` | unconfirmed | yes | See what you've collected |
| Player tooltips | Hover a player | `player_progress.lua` | 0.3.30 | yes | See what you've collected |
| /everloot link | `/everloot link <code>`, `/everloot link clear`, or Settings, Actions: the **Link** box | `link.lua` | 0.3.15 | yes, for private sync | Help build the Forever database |
| Observations | Switches "World", "Recipes and trainers", "Zone map corners" | `openworld.lua`, `itemfacts.lua`, `professions.lua`, `mapbounds.lua` | 0.2.1 | no (upload page or Desktop App sends it) | Help build the Forever database |
| Census | `/everloot census on`, `off`, `/everloot census`; switch "Census" | `census.lua` | 0.3.4 | no | Help build the Forever database |
| Player pages | `/everloot players on`, `off`, `/everloot players`; switch "Player pages" | `players.lua` | 0.3.4 | no | Help build the Forever database |
| Guild data | Switch "Guild" | `guild.lua` | unconfirmed | no | Help build the Forever database |
| Character roster | Switch "Your characters" | `roster.lua` | unconfirmed | no | Help build the Forever database |
| Installed addon list | `/everloot addons on`, `off`; switch "Installed addon list" | `addons.lua` | 0.2.6 | no | Help build the Forever database |
| /everloot version | `/everloot version`, or Settings, Actions: **Print version** | `core.lua` | 0.3.22 | no | Commands |

## Not shown on the listing

Commands that stay in the add-on but are not described on CurseForge. The check's allowlist names the same
words.

| Command | Why it stays off the listing |
| --- | --- |
| `/everloot status` | A count of the rows in the saved file and any game call this client lacks; a support aid, printed with no arguments as well. Settings, Actions: **Print status**. |
| `/everloot selftest` | Checks the talent API on a new client build and writes the result to the saved file, for development. Settings, Actions: **Run self-test**. |
| `/everloot talents` | Prints the talent build the add-on reads, the same read the self-test uses, for debugging plans. Settings, Actions: **Print talents**. |
| `/everloot settings`, `/everloot config` | Other spellings of `/everloot options`, which the listing names. |
| `/everloot report` | The command behind the **Report a problem** button, listed as the button in the table above. |
| `/everloot pulls` | Boss pull summaries load only when `E.RUN_RECORDS` is true in `addon/core.lua`; it is false in released builds. The "Boss pulls" switch is hidden with it. |

## Not released

Kept out of this page until they are in a tagged addon release: the vendor helpers in pull request #1342.
