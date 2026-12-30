-- Everloot settings page: Esc > Options > AddOns > Everloot, or /everloot options. One switch per module and
-- the first-visit auction introduction, each with what it records and where it goes. A switch with a /everloot command
-- runs that command, so the page and chat behave the same (turning the census, players, completion or addon
-- list off deletes their rows); the others set the toggle. Every change applies after a /reload, which the
-- Reload button does. Settings API (modern clients), then the older interface options, then a plain window.

local E = Everloot
local O = {}
E.Options = O

local COOLDOWN_NUMBERS = "countdownForCooldowns"

local function cooldownNumbers()
  if not (C_CVar and type(C_CVar.GetCVarBool) == "function") then return end
  local ok, value = pcall(C_CVar.GetCVarBool, COOLDOWN_NUMBERS)
  if ok and type(E.Readable(value)) == "boolean" then return value end
end

-- In page order. `group` is the settings page the row sits on (O.GROUPS); `command` is the /everloot word; `field` is a top-level EverlootDB key instead of a toggle;
-- `defaultOff` reads a missing field as off; `live` applies at once, without a reload.
O.ROWS = {
  { key = "window", group = "general", label = "Everloot window",
    text = "The window from the minimap button and /everloot window. It shows what this file holds and records nothing; off leaves recording as it is." },
  { key = "minimapButton", group = "general", field = true, label = "Minimap button",
    text = "The Everloot button on the minimap: click it for the window, right-click for these settings, hover it for other addons' buttons. Off hides it after a reload; /everloot window still opens the window." },
  { key = "flight", group = "general", command = "flight", label = "Flight path bar",
    text = "A route bar at the top of the screen while flying. Learns the time from confirmed arrivals and estimates the next trip. The last three times per route and realm stay in this file; never uploaded." },
  { key = "buttons", group = "general", command = "buttons", label = "Addon buttons in the Everloot button",
    text = "Other addons' minimap buttons gather into the Everloot minimap button; hover it to use them. Records nothing; off puts them back after a reload." },
  { key = "auctions", group = "auction", command = "auctions", label = "Auction scans",
    text = "Scan this house from the Everloot tab at the auction house, one click at a time. Item prices and quantities, never sellers. The searches you make at the house also refresh this house's prices for the items you looked at, on this computer only. Off keeps the tab for lookups and lists; only scanning stops." },
  { key = "scanPrompt", group = "auction", command = "scanprompt", field = true, label = "First-visit auction introduction",
    text = "Explain scanning once in chat when you first visit an auction house. No floating popup. Scanning works either way." },
  { key = "deals", group = "auction", command = "deals", field = true, label = "Deals",
    text = "A Deals page in the Everloot tab: items in your latest scan at least 40% under this house's Everloot market value, saving 10s or more each after the cut, plus a Vendor list: items a merchant pays more for than the buyout, without weapons and armor. Reads your scan, the price file and the game's item details. Records nothing; /reload to apply." },
  { key = "sellCheck", group = "auction", field = true, live = true, label = "Vendor check when you sell",
    text = "In the Sell tab, a line under Post when a vendor pays more than your price brings in after the house's cut, when the gain is smaller than the deposit you lose if it does not sell, or when disenchanting looks better. It also warns when your price is at least 40% below this house's normal price, or says when there is no normal price to compare. Never changes a price or posts. Records nothing; applies at once." },
  { key = "sellPrice", group = "auction", field = true, live = true, label = "Suggested price when nothing is listed",
    text = "When the house lists none of the item you put in the Sell tab, Everloot fills in this house's market value instead of Blizzard's multiple of the vendor price, only when that beats a vendor by more than the deposit. Never changes a matched listing or a price you typed, and never posts. Applies at once." },
  { key = "merchantSell", group = "helpers", field = true, live = true, label = "Sell low-value items at merchants",
    text = "A button under the merchant window sells, one press at a time, up to 12 stacks a vendor pays more for than your auction house after its cut. The buyback tab undoes them; items on a shopping list are kept. Greys stay with Blizzard's Sell All Junk button. Applies at once." },
  { key = "autoVendor", group = "helpers", command = "vendor", field = true, defaultOff = true, label = "Sell greys and repair at merchants",
    text = "When a merchant window opens: sells grey items and repairs with your own gold, never the guild bank. Records nothing itself." },
  { key = "mailCollect", group = "helpers", command = "mail", field = true, defaultOff = true, label = "Collect all at the mailbox",
    text = "A button that takes money and items from auction letters only, one at a time. Skips cash on delivery and other letters." },
  { key = "nativeCrafting", group = "helpers", perCharacter = true, live = true, label = "Profit in the profession window",
    text = "Profit tags on recipe rows, an Everloot list beside the profession window that sorts and filters by profit, the cost summary under the selected recipe, and training payback in trainer window hovers. This character only. Off by default while CraftProfit is loaded; your choice here wins. Off while the Everloot window is off (Collect data only). Records nothing; applies at once." },
  { key = "class_training", group = "helpers", live = true, label = "Class training after a level-up",
    text = "Remembers what your class trainer lists when you open their window, for your characters of that class. After a level-up, once combat ends, a window lists the skills you can now train and don't know, their total cost and the trainer last seen. /everloot training opens it. Never trains, buys or moves you; records nothing for the site." },
  { key = "farm", group = "helpers", live = true, label = "Farm helper",
    text = "A small window with your gold per hour session, suggested farms (what ore and herbs sell for on your auction house, and their zones) and your own ore and herb spots: where you mined or picked, grouped when close together, and how long ago. While a session runs, an arrow points to your next spot with its distance; the window's Arrow button turns it off. /everloot gph farm opens it. The spots stay in this file and are never uploaded or shared. Off draws nothing and saves no new spots; the ones you have stay. It never moves you, targets or gathers. Applies at once." },
  -- The farm helper's marks (farm_marks.lua): `mark` names the setting farm.lua keeps. They follow the Farm helper switch.
  { key = "farmMarksMap", group = "helpers", mark = "map", live = true, label = "Farm marks on the world map",
    text = "While a gold per hour session runs, your ore and herb spots are marked on the world map: the ones on the map you are looking at, of the farm you picked or of the zone you are in. Ore and herbs have a colour each. Not in a dungeon or raid. Applies at once." },
  { key = "farmMarksMinimap", group = "helpers", mark = "minimap", live = true, label = "Farm marks on the minimap",
    text = "The same spots on the minimap while a session runs. They follow its zoom, and your facing when the minimap turns with you. A spot outside the minimap is not shown. Applies at once." },
  { key = "farmMarkSize", group = "helpers", mark = "size", live = true, choices = { "medium", "large", "small" }, choiceWidth = 94,
    label = "Farm mark size", text = "Click to choose Medium, Large or Small. One size for the marks on the world map and the minimap. Applies at once." },
  { key = "farmMarkOpacity", group = "helpers", mark = "opacity", live = true, choices = { "100%", "75%", "50%" }, choiceWidth = 94,
    label = "Farm mark opacity", text = "Click to choose 100%, 75% or 50%: how solid the marks are on the world map and the minimap. Applies at once." },
  { key = "census", group = "data", command = "census", label = "Census",
    text = "Race, class, level and faction of your characters and of players near you, nameplates included. Never names, guilds, gear or places. Off deletes its rows." },
  { key = "openworld", group = "data", label = "World",
    text = "NPCs, loot, quests, vendors and items you see, and where you stood at NPC windows and herbs, ore and chests, and the stats on the item tooltips you see. Anonymous: no character or guild names." },
  { key = "professions", group = "data", label = "Recipes and trainers",
    text = "At profession and trainer windows you open: each recipe you know with its colour at your rank, product and reagents, and each trainer recipe's required rank and cost. Never crafts or trains. Stays in this file until it is sent." },
  { key = "mapbounds", group = "data", label = "Zone map corners",
    text = "Each zone's corners in world coordinates, once per zone per game build, so the site can place zone coordinates on one map. Nothing about you. Stays in this file until it is sent." },
  { key = "gold", group = "data", label = "Your gold",
    text = "Your own gold in and out, for gold per hour. Sent only if you share it on the upload page. Also your character's lifetime gold statistics, which never go in an upload; only the Desktop App's private sync sends them, for a character you linked. Off deletes the lifetime statistics." },
  { key = "roster", group = "data", label = "Your characters",
    text = "Character details, experience, location, gold, professions and cooldowns on this computer. Reload or log out to save quest progress and Onyxia entry for Desktop Chat. The roster stays in this file. Open Cooldown tracker under Professions or use /everloot tracker." },
  { key = "inventoryCapture", group = "data", field = true, defaultOff = true, live = true, label = "Local inventory snapshots",
    text = "Saves counts and observation times for your bags, opened bank and opened mail on this computer. No stock goes in public uploads. Bag and bank counts can sync privately through the Desktop App for a linked character after you separately allow it on the website. Mail stays on this computer. Turning this off deletes the local snapshots." },
  { key = "worldpvp", group = "data", label = "World PvP history",
    text = "Keeps the last 200 open-world killing blows per character here. Desktop syncs a linked character's own kills to private website history when it is available. Opponent names stay here. Reload to start after changing this setting. Turning it off stops capture and deletes the local journal immediately." },
  { key = "guild", group = "data", label = "Guild",
    text = "Your guild's roster, lockouts and loot. Published only through an officer's upload." },
  { key = "completion", group = "data", command = "completion", label = "Completion tracker",
    text = "The game's achievement, reputation, title and quest chain lists, read only, and your titles, dungeon and raid lockouts and boss kills. Achievements, reputation and quest history are read from the game for the window. Active quest progress belongs to Your characters and stays local. The lists and titles leave from the upload page; titles and lockouts also through the Desktop App's private sync, for a character you linked. Lockouts never go in an upload. Your boss kills sync through the Everloot Desktop App's private sync for a linked character and are public on the character page, guild page and rankings. Hiding a character or guild removes it from those views. No other player's name is recorded for your kill history. Off deletes its rows." },
  { key = "addons", group = "data", command = "addons", label = "Installed addon list",
    text = "Each installed addon's name and version. Sent only from the upload page. Off deletes its rows." },
  { key = "players", group = "data", command = "players", label = "Player pages",
    text = "Name, realm, race, class, level and guild of characters you see, for the site's player pages. On in a new install. Sent from the upload page, or by the Desktop App while its player pages setting is on. Off deletes its rows." },
}
if E.DungeonRecording then
  O.ROWS[#O.ROWS + 1] = { key = "dungeonRecording", group = "general", field = true, live = true,
    choices = { "ask", "automatic", "off" }, choiceWidth = 94,
    label = "Dungeon recording", text = "Ask on entry, start automatically with Advanced Combat Logging, or turn entry controls off. You can always start a run from the Everloot window." }
end
if E.TargetRange then
  O.ROWS[#O.ROWS + 1] = { key = "targetRange", group = "general", command = "range", field = true, defaultOff = true, live = true,
    label = "Target Range", text = "Shows yards and tracked attacks, plus a range dot on the enemy. Hover the badge for help. Hold Shift and drag to place it anywhere." }
  O.ROWS[#O.ROWS + 1] = { key = "targetRangePlacement", group = "general", field = true, live = true,
    choices = { "player frame", "near chat" }, choiceWidth = 94, apply = E.TargetRange.SetPlacement,
    label = "Range badge placement", text = "Choose Player frame or Near chat. Near chat uses the space below chat when it fits and above it when it doesn't. Choosing a preset replaces a dragged position." }
  O.ROWS[#O.ROWS + 1] = { key = "targetRangePlateSide", group = "general", field = true, live = true, choices = E.TargetRange.SIDES,
    label = "Range dot on the nameplate",
    text = "Click to choose Left, Right or Top: where the range dot sits on the selected enemy's nameplate. Left keeps it clear of the crowd-control icons the game stacks on the right. Records nothing; applies at once." }
end
if cooldownNumbers() ~= nil and type(C_CVar.SetCVar) == "function" then
  O.ROWS[#O.ROWS + 1] = { key = "actionCooldownNumbers", group = "general", live = true,
    label = "Action bar cooldown numbers", text = "Show time remaining on action bar icons. Uses the game's Show Numbers for Cooldowns setting and applies immediately." }
end
-- Only in the builds that carry the pulls module (E.RUN_RECORDS in core.lua).
if E.Pulls then
  O.ROWS[#O.ROWS + 1] = { key = "pulls", group = "data", command = "pulls", label = "Boss pulls",
    text = "After each boss pull: your group's names, classes, roles and the game's damage meter totals. Sent from the upload page or the Desktop App. Off deletes its rows." }
end
-- What the item tooltip shows (prices.lua reads them through E.TooltipShows on every hover). They record nothing.
O.ROWS[#O.ROWS + 1] = { key = "tooltipMarket", group = "tooltips", field = true, live = true, label = "Prices",
  text = "Community market value, min buyout and historical price, your own last scan and the vendor price. Records nothing; applies at once." }
O.ROWS[#O.ROWS + 1] = { key = "tooltipVendor", group = "tooltips", field = true, live = true, label = "Vendor price in tooltips",
  text = "What a vendor pays for one unit, in every item tooltip. Hold Shift over a stack and every price in the tooltip reads for the whole stack. Records nothing; applies at once." }
O.ROWS[#O.ROWS + 1] = { key = "tooltipHistory", group = "tooltips", field = true, live = true, label = "Your sale and purchase history",
  text = "Your last sale, average sale and units sold, and what you paid where your gold ledger knows it, over the ledger's last 90 days, from your characters on this realm. Read from this file. Records nothing; applies at once." }
O.ROWS[#O.ROWS + 1] = { key = "tooltipPaidNow", group = "tooltips", field = true, live = true, label = "Paid against lowest now",
  text = "For an item your gold ledger shows you bought at the auction house: what you paid on average and the lowest buyout the prices show now, with its source. Read from this file. Records nothing; applies at once." }
O.ROWS[#O.ROWS + 1] = { key = "tooltipSources", group = "tooltips", field = true, live = true, label = "Item sources",
  text = "Who drops it, who sells it, the recipes it is a reagent for and the zones you met its sources in. Records nothing; applies at once." }
O.ROWS[#O.ROWS + 1] = { key = "tooltipDisenchant", group = "tooltips", field = true, live = true, label = "Disenchant estimate",
  text = "Disenchanting against selling at this character's house prices, observed material yields, and what your own disenchants of the item gave. Records nothing; applies at once." }
O.ROWS[#O.ROWS + 1] = { key = "tooltipLikelySales", group = "tooltips", field = true, live = true, label = "Likely sales in tooltips",
  text = "At the auction house, hold Shift over an item for what likely sold near its price this week, inferred from your own scans of this house. An estimate, never the house's records. Records nothing; applies at once." }

-- The settings pages, in the game's list under Everloot. Everloot itself is the overview: what this file holds and
-- where the switches are. A client without sub-pages keeps every switch on one page, in O.ROWS order.
O.ROWS[#O.ROWS + 1] = { key = "tooltip", group = "tooltips", field = true, live = true,
  choices = { "full", "compact", "off" }, label = "Detail",
  text = "Click to choose Full, Compact (market value and your scan) or Off. Compact keeps price-age warnings; hold Alt over an item to see the full detail. Records nothing; applies at once." }

O.GROUPS = {
  { key = "general", name = "General",
    intro = "The Everloot window and minimap controls." },
  { key = "tooltips", name = "Tooltips",
    intro = "Choose what appears when you hover an item. These settings record nothing and apply immediately." },
  { key = "auction", name = "Auction House",
    intro = "Scan prices from the Everloot tab at the auction house. Scans only start when you click." },
  { key = "helpers", name = "Helpers",
    intro = "Optional helpers at merchants and the mailbox." },
  { key = "data", name = "Data Sharing",
    intro = "Recording and sharing controls. Each setting explains what is recorded, what stays local and how it can be sent." },
  { key = "actions", name = "Actions",
    intro = "Buttons for the commands that had none: each runs exactly what its /everloot command runs." },
  { key = "commands", name = "Commands",
    intro = "Every command has a button. This list says where it is." },
}
O.INTRO = "What the addon records. Everything stays in your saved file until the Everloot Desktop App or the upload page sends it, as each line says."
O.OVERVIEW = "The switches are on the pages under Everloot in this list: General, Tooltips, Auction House, Helpers and Data Sharing. "
  .. "Actions holds a button for each command that has no switch, and Commands lists every command beside the control that does the same."

-- Buttons for the commands that had no visible control. Each runs exactly what its command runs; a row with `input`
-- hands the box's text to the command as its argument. `action` is the command word, for Everloot.Controls below.
O.ACTIONS = {
  { action = "setup", button = "Run setup again", label = "Setup questions",
    text = "Asks again which features to use: Everything, Collect data only or Choose myself. The same as /everloot setup.",
    run = function() O.AskSetup(true) end },
  { action = "status", button = "Print status", label = "Status in chat",
    text = "Prints the version, each module and how many rows the saved file holds. The same as /everloot status.",
    run = function() print(E:Status()) end },
  { action = "version", button = "Print version", label = "Version in chat",
    text = "Prints the addon version to quote in a report. The same as /everloot version.",
    run = function() print("Everloot " .. E.VERSION) end },
  { action = "where", button = "Where is it", label = "Where an item or NPC was seen", input = "Item link, item id or NPC name",
    text = "Lists drops, vendors and NPC locations from your own saved sightings. The same as /everloot where.",
    run = function(value) E.WhereCommand(value or "") end },
  { action = "bagcheck", button = "Check bags", label = "Bag check",
    text = "Copies item ids and quantities for everloot.app/tools/bags/value; needs Local inventory snapshots. The same as /everloot bagcheck.",
    run = function() if E.Inventory then E.Inventory.OpenBagCheck("bags") else print("Everloot: bag check is not available in this client.") end end },
  { action = "bagcheck", button = "Check bank", label = "Bank check",
    text = "The same for the bank, with the bank open. The same as /everloot bagcheck bank.",
    run = function() if E.Inventory then E.Inventory.OpenBagCheck("bank") else print("Everloot: bag check is not available in this client.") end end },
  { action = "crates", button = "Open crates", label = "Waylaid Crates",
    text = "Shows what each material bundle of the Waylaid Crates in your bags costs here, what you already hold, and which is cheapest. The same as /everloot crates.",
    run = function() if E.CratesView then E.CratesView.Open() else print("Everloot: Waylaid Crates is not available in this client.") end end },
  { action = "disenchant", button = "Open review", label = "Disenchant Review",
    text = "Opens the Disenchant Review window for the items in your bags. The same as /everloot disenchant.",
    run = function() if E.DisenchantReview then E.DisenchantReview.Open() else print("Everloot: Disenchant Review is not available in this client.") end end },
  { action = "shuffles", button = "Open shuffles", label = "Shuffles",
    text = "Picks a material in your bags and shows what the crafts you know could turn it into, and where selling pays most. The same as /everloot shuffles.",
    run = function() if E.ShufflesView then E.ShufflesView.Open() else print("Everloot: Shuffles is not available in this client.") end end },
  { action = "training", button = "Open training", label = "Class training",
    text = "Lists the skills your class trainer listed that this character can train now and doesn't know, with their total cost. The same as /everloot training.",
    run = function() if E.ClassTraining then E.ClassTraining.Command() else print("Everloot: class training is not available in this client.") end end },
  { action = "link", button = "Link", label = "Link this character to your everloot.app account", input = "Code from the site, or clear",
    text = "Enter the code the site shows; empty counts the links, clear removes them. The same as /everloot link.",
    run = function(value) if E.Link then E.Link.Command(value or "") else print("Everloot: linking is not available in this client.") end end },
  { action = "ask", button = "Ask", label = "Ask Everloot", input = "Your question",
    text = "Leaves a question for the Everloot Desktop App to answer. The same as /ask.",
    run = function(value) if E.Ask then E:Ask(value or "") else print("Everloot: /ask is not available in this client.") end end },
  { action = "selftest", button = "Run self-test", label = "Talent self-test",
    text = "Checks the talent calls the addon relies on and prints PASS, FAIL, SKIP and INFO lines. The same as /everloot selftest.",
    run = function() if E.SelfTest then E.SelfTest() else print("Everloot: the self-test is not available in this client.") end end },
  { action = "talents", button = "Print talents", label = "Talent build in chat",
    text = "Prints your talent build per spec group, with a share code. The same as /everloot talents.",
    run = function() if E.PrintTalents then E.PrintTalents() else print("Everloot: the talent read is not available in this client.") end end },
}

-- Every /everloot command and the visible control that does the same thing: the page it is on and the control's
-- name. `switch` means a settings row above with that command; `action` a button in O.ACTIONS; `module` and
-- `match` the file and the text of a control built elsewhere, which scripts/check_controls.py reads to prove it
-- exists. The Commands page prints this list. A command without a line here fails that check.
O.CONTROLS = {
  { command = "window", page = "Minimap", control = "the Everloot button, left-click", module = "minimap.lua", match = "E.Window.Toggle" },
  { command = "options", page = "Minimap", control = "the Everloot button, right-click; also the window's Settings tab", module = "minimap.lua", match = "E.Options.Open" },
  { command = "settings", page = "Minimap", control = "the Everloot button, right-click (another spelling of /everloot options)", module = "minimap.lua", match = "E.Options.Open" },
  { command = "config", page = "Minimap", control = "the Everloot button, right-click (another spelling of /everloot options)", module = "minimap.lua", match = "E.Options.Open" },
  { command = "setup", page = "Settings, Actions", control = "Run setup again", action = true },
  { command = "status", page = "Settings, Actions", control = "Print status", action = true },
  { command = "version", page = "Settings, Actions", control = "Print version", action = true },
  { command = "where", page = "Settings, Actions", control = "the Where is it box", action = true },
  { command = "bagcheck", page = "Settings, Actions", control = "Check bags and Check bank", action = true },
  { command = "disenchant", page = "Settings, Actions", control = "Open review", action = true },
  { command = "crates", page = "Settings, Actions", control = "Open crates", action = true },
  { command = "shuffles", page = "Settings, Actions", control = "Open shuffles", action = true },
  { command = "training", page = "Settings, Actions", control = "Open training", action = true },
  { command = "link", page = "Settings, Actions", control = "the Link box", action = true },
  { command = "ask", page = "Settings, Actions", control = "the Ask box", action = true },
  { command = "selftest", page = "Settings, Actions", control = "Run self-test", action = true },
  { command = "talents", page = "Settings, Actions", control = "Print talents", action = true },
  { command = "report", page = "Settings and the window's Home tab", control = "the Report a problem button", module = "options.lua", match = "Report a problem" },
  { command = "scan", page = "Auction house, Everloot tab", control = "the Scan prices button", module = "auctiontab.lua", match = "Scan prices" },
  { command = "price", page = "Auction house, Everloot tab", control = "the Look up a price box and Search", module = "auctiontab.lua", match = "Look up a price" },
  { command = "deals", page = "Auction house, Everloot tab", control = "the Deals page (the switch Deals shows or hides it)", module = "auctiontab.lua", match = "OpenDeals" },
  { command = "gph", page = "Window, Home tab and Gold, Session", control = "the Start, Pause, Resume and Stop buttons", module = "window.lua", match = "gphButton" },
  { command = "tracker", page = "Window, Professions tab", control = "the Cooldown tracker line's Show tracker button", module = "view_professions.lua", match = "trackerButton" },
  { command = "planner", page = "Planner window (the minimap button while the window is off)", control = "the Talents and Raid tabs", module = "planner.lua", match = "Talents" },
  { command = "plan", page = "Planner window, Talents tab", control = "the Website code or link box, Import and Clear plan", module = "planner.lua", match = "WEBSITE CODE OR LINK" },
  { command = "raid", page = "Planner window, Raid tab", control = "the Website code or link box, Import and Copy plan link", module = "planner.lua", match = "Copy plan link" },
  { command = "auctions", page = "Settings, Auction House", control = "the switch Auction scans", switch = true },
  { command = "scanprompt", page = "Settings, Auction House", control = "the switch First-visit auction introduction", switch = true },
  { command = "flight", page = "Settings, General", control = "the switch Flight path bar", switch = true },
  { command = "buttons", page = "Settings, General", control = "the switch Addon buttons in the Everloot button", switch = true },
  { command = "range", page = "Settings, General", control = "Target Range, Range badge placement and Range dot on the nameplate", switch = true },
  { command = "vendor", page = "Settings, Helpers", control = "the switch Sell greys and repair at merchants", switch = true },
  { command = "mail", page = "Settings, Helpers", control = "the switch Collect all at the mailbox", switch = true },
  { command = "census", page = "Settings, Data Sharing", control = "the switch Census", switch = true },
  { command = "completion", page = "Settings, Data Sharing", control = "the switch Completion tracker", switch = true },
  { command = "addons", page = "Settings, Data Sharing", control = "the switch Installed addon list", switch = true },
  { command = "players", page = "Settings, Data Sharing", control = "the switch Player pages", switch = true },
  { command = "pulls", page = "Settings, Data Sharing", control = "the switch Boss pulls (development builds only)", switch = true },
}
E.Controls = {}
for _, c in ipairs(O.CONTROLS) do E.Controls[c.command] = c end

--- One line of the Commands page: the command, where its control is and what it is called.
function O.CommandLine(c)
  local spelled = c.command == "ask" and "/ask or /everloot ask" or ("/everloot " .. c.command)
  return spelled .. "  -  " .. c.page .. ": " .. c.control
end

--- The rows of one page, in O.ROWS order.
function O.RowsOf(group)
  local rows = {}
  for _, row in ipairs(O.ROWS) do
    if row.group == group then rows[#rows + 1] = row end
  end
  return rows
end

-- "What you've added": rows of each kind in the saved file now, shown under the switches.
O.ADDED = {
  loot = "Loot windows", npc_sighting = "NPC sightings", quest = "Quests", recipe_observed = "Recipe colours",
  item_fact = "Item facts", auction_scan = "Auction scans", census_seen = "Players seen", map_bounds = "Zones mapped",
  npc = "NPCs", object_sighting = "Objects", instance_entrance = "Instance entrances", encounter = "Encounters",
  instance_run = "Instance runs", guild_snapshot = "Guild snapshots", raid_lockout = "Raid lockouts",
  attendance = "Attendance", loot_award = "Loot awards", vendor = "Vendors",
  collection_catalog = "Collection catalogue", collection_owned = "Your collection", auction_snapshot = "Auction snapshots",
  recipe_seen = "Recipes", trainer_seen = "Trainer recipes", price_seen = "Prices seen", gold_snapshot = "Gold snapshots",
  money_event = "Gold changes", addon_seen = "Addons", guild_kill = "Guild kills",
  achievement_catalog = "Achievement catalogue", reputation_catalog = "Reputation catalogue", title_catalog = "Title catalogue",
  quest_chain_catalog = "Quest chains", title_owned = "Your titles", census_self = "Your census", player_seen = "Player pages",
  character_link = "Character links", pull_summary = "Boss pulls", lockout_owned = "Your lockouts", boss_kill_owned = "Your boss kills",
  wealth_owned = "Your lifetime gold",
}

function O.AddedRows()
  local kinds, rows = {}, {}
  for kind, store in pairs(EverlootDB.records or {}) do
    if type(store) == "table" and #store > 0 then kinds[#kinds + 1] = kind end
  end
  table.sort(kinds)
  for _, kind in ipairs(kinds) do rows[#rows + 1] = (O.ADDED[kind] or kind) .. ": " .. tostring(E:Count(kind)) end
  return rows
end

-- A row of the farm helper's marks (row.mark names the setting): farm.lua keeps it, and the marks follow at once.
local function markValue(row)
  return E.Farm and E.Farm.Mark(row.mark)
end

local function setMark(row, value)
  if E.Farm then E.Farm.SetMark(row.mark, value) end
  if E.FarmMarks then E.FarmMarks.Check() end
end

function O.Choice(row)
  local value = EverlootDB[row.key]
  if row.mark then value = markValue(row) end
  for _, choice in ipairs(row.choices) do if choice == value then return value end end
  return row.choices[1]
end

local function choiceLabel(row)
  local label = O.Choice(row):gsub("^%l", string.upper)
  return label
end

-- Addons whose own profit display Everloot's profession-window estimates would duplicate. Folder names only.
O.CRAFTPROFIT = { "CraftProfit" }

--- True while CraftProfit is loaded.
function O.CraftProfitLoaded()
  local loaded = (C_AddOns and C_AddOns.IsAddOnLoaded) or IsAddOnLoaded
  if type(loaded) ~= "function" then return false end
  for _, name in ipairs(O.CRAFTPROFIT) do
    local ok, yes = pcall(loaded, name)
    if ok and E.Readable(yes) then return true end
  end
  return false
end

-- A character whose key cannot be read keeps its choice for this session only.
local sessionChoice

--- This character's own choice for the profession window estimates: true, false, or nil when it never chose.
function O.NativeCraftingChoice()
  local key = E.CharacterKey()
  if not key then return sessionChoice end
  local saved = EverlootDB.nativeCrafting
  if type(saved) ~= "table" or type(saved[key]) ~= "boolean" then return nil end
  return saved[key]
end

--- Saves this character's choice and redraws the profession window and an open Options page.
function O.SetNativeCrafting(on)
  on = on and true or false
  local key = E.CharacterKey()
  if key then
    if type(EverlootDB.nativeCrafting) ~= "table" then EverlootDB.nativeCrafting = {} end
    EverlootDB.nativeCrafting[key] = on
  else
    sessionChoice = on
  end
  if E.RefreshNativeCrafting then pcall(E.RefreshNativeCrafting) end
  O.Refresh()
end

--- Where crafted items are valued for profit, for every crafting estimate: "ah" (the default) or "vendor".
function O.CraftDestination()
  return EverlootDB.craftDestination == "vendor" and "vendor" or "ah"
end

--- Saves the destination and reprices every visible crafting surface.
function O.SetCraftDestination(destination)
  EverlootDB.craftDestination = destination == "vendor" and "vendor" or "ah"
  if E.RefreshNativeCrafting then pcall(E.RefreshNativeCrafting)
  elseif E.Window and E.Window.RefreshCrafting then pcall(E.Window.RefreshCrafting) end
end

--- Where crafting estimates take auction prices from (crafting_sources.lua): "everloot" (the default), "auctionator"
--- or "tsm", and whether Everloot's prices fill in, marked as fallback, where that source has none.
function O.CraftSource()
  local CS = E.CraftingSources
  if not CS then return "everloot", false end
  return CS.Choice()
end

--- Saves the source and the fallback switch (only those) and reprices every visible crafting surface. Never starts a
--- scan or a search.
function O.SetCraftSource(name, fallback)
  local CS = E.CraftingSources
  if not CS then return end
  CS.SetChoice(name, fallback)
  if E.RefreshNativeCrafting then pcall(E.RefreshNativeCrafting)
  elseif E.Window and E.Window.RefreshCrafting then pcall(E.Window.RefreshCrafting) end
end

-- The source button's order: each other addon on its own, then with the Everloot fallback.
local SOURCE_CYCLE = { { "everloot", false }, { "auctionator", false }, { "auctionator", true }, { "tsm", false },
  { "tsm", true } }

--- Moves the choice to the next one in the source button's order and returns it.
function O.NextCraftSource()
  local name, fallback = O.CraftSource()
  local at = 1
  for i, c in ipairs(SOURCE_CYCLE) do if c[1] == name and c[2] == fallback then at = i end end
  local nxt = SOURCE_CYCLE[at % #SOURCE_CYCLE + 1]
  O.SetCraftSource(nxt[1], nxt[2])
  return O.CraftSource()
end

--- How the source button reads: "Prices: Everloot", "Prices: TSM", "Prices: TSM, else Everloot".
function O.CraftSourceText()
  local name, fallback = O.CraftSource()
  local CS = E.CraftingSources
  local label = CS and CS.Label(name) or "Everloot"
  return "Prices: " .. label .. (fallback and ", else Everloot" or "")
end

--- Whether the profession window shows Everloot's estimates, and why: "recorder" (the Everloot window is off, as
--- Collect data only sets it; this wins over everything), "chosen" (this character's choice), "craftprofit" (off
--- while CraftProfit is loaded and the character never chose) or "default".
function O.NativeCrafting()
  if not E:IsEnabled("window") then return false, "recorder" end
  local choice = O.NativeCraftingChoice()
  if choice ~= nil then return choice, "chosen" end
  if O.CraftProfitLoaded() then return false, "craftprofit" end
  return true, "default"
end

function O.IsOn(row)
  if row.key == "actionCooldownNumbers" then return cooldownNumbers() == true end
  if row.choices then return O.Choice(row) ~= "off" end
  if row.mark then return markValue(row) == true end
  if row.perCharacter then
    local choice = O.NativeCraftingChoice()
    if choice == nil then return not O.CraftProfitLoaded() end
    return choice
  end
  if row.field then
    if row.defaultOff then return EverlootDB[row.key] == true end
    return EverlootDB[row.key] ~= false
  end
  return EverlootDB.toggles[row.key] ~= false
end

--- Sets one row: through its /everloot command when it has one, so chat and the page agree.
function O.Set(row, on)
  if row.command and SlashCmdList and SlashCmdList.EVERLOOT then
    SlashCmdList.EVERLOOT(row.command .. (on and " on" or " off"))
  elseif row.key == "actionCooldownNumbers" then
    local ok, changed = pcall(C_CVar and C_CVar.SetCVar, COOLDOWN_NUMBERS, on and "1" or "0")
    if not ok or changed ~= true then print("Everloot: the game could not update action bar cooldown numbers.") end
  elseif row.mark then
    setMark(row, on)
  elseif row.perCharacter then
    O.SetNativeCrafting(on)
  elseif row.field then
    EverlootDB[row.key] = on
    if row.key == "inventoryCapture" and not on and E.Inventory then E.Inventory.Withdraw() end
  else
    EverlootDB.toggles[row.key] = on
    if row.key == "gold" and not on and E.Wealth then E.Wealth.Withdraw() end
    if row.key == "worldpvp" and not on and E.WorldPvP then E.WorldPvP.Withdraw() end
    if row.key == "farm" then
      if not on and E.Farm then E.Farm.Hide() end
      if E.Gph then E.Gph.FollowSwitch() end
      if E.FarmArrow then E.FarmArrow.Check() end
      if E.FarmMarks then E.FarmMarks.Check() end
    end
  end
  O.changed = O.changed or not row.live
  O.Refresh()
end

-- Kinds of rows each command deletes when it turns off (core.lua: the Withdraw of each module), for the
-- confirmation the page asks first. The slash command stays direct.
O.DELETES = {
  census = { "census_self", "census_seen" },
  players = { "player_seen", "guild_kill" },
  addons = { "addon_seen" },
  completion = { "achievement_catalog", "reputation_catalog", "title_catalog", "quest_chain_catalog",
    "title_owned", "lockout_owned", "boss_kill_owned" },
  gold = { "wealth_owned" },
}

--- How many rows turning this row off would delete.
function O.RowsToDelete(row)
  local n = 0
  for _, kind in ipairs(O.DELETES[row.key] or {}) do n = n + E:Count(kind) end
  return n
end

local ASK = "Turn off %s and delete %d recorded rows?"
local NOT_UPLOADED = " They have not necessarily been uploaded."

--- The question for turning this row off: the upload sentence only when a kind it deletes can be uploaded at all.
function O.TurnOffText(row)
  local localOnly = {}
  for _, kind in ipairs(E.LOCAL_ONLY_KINDS or {}) do localOnly[kind] = true end
  for _, kind in ipairs(O.DELETES[row.key] or {}) do
    if not localOnly[kind] then return ASK .. NOT_UPLOADED end
  end
  return ASK
end

if StaticPopupDialogs then
  StaticPopupDialogs["EVERLOOT_TURN_OFF"] = {
    text = ASK .. NOT_UPLOADED,
    button1 = "Turn off and delete",
    button2 = "Cancel",
    OnAccept = function()
      local row = O.pending
      O.pending = nil
      if row then O.Set(row, false) end
    end,
    OnCancel = function()
      O.pending = nil
      O.Refresh()
    end,
    timeout = 0, whileDead = 1, hideOnEscape = 1,
  }
end

--- A click on a switch on the page. Turning off a row whose command deletes recorded rows asks first;
--- everything else is O.Set as before.
function O.Click(row, on)
  if not on and O.DELETES[row.key] and StaticPopup_Show and StaticPopupDialogs and StaticPopupDialogs["EVERLOOT_TURN_OFF"] then
    local n = O.RowsToDelete(row)
    if n > 0 then
      O.pending = row
      StaticPopupDialogs["EVERLOOT_TURN_OFF"].text = O.TurnOffText(row)
      local ok, shown = pcall(StaticPopup_Show, "EVERLOOT_TURN_OFF", row.label, n)
      if ok and shown then
        O.Refresh() -- the switch stays on until the answer
        return
      end
      O.pending = nil
    end
  end
  O.Set(row, on)
end

local words

local function tooltipExample()
  local mode = EverlootDB.tooltip
  if mode == "off" then return "Sample tooltip\nEverloot tooltip details are off." end
  local lines = {}
  if EverlootDB.tooltipMarket ~= false then
    lines[#lines + 1] = "Market value · 2g 40s · Horde · 1 day old"
    if mode ~= "compact" then lines[#lines + 1] = "Minimum buyout · 2g 15s" end
  end
  if EverlootDB.tooltipVendor ~= false then lines[#lines + 1] = "Vendor pays · 12s · Shift for the stack" end
  if mode ~= "compact" then
    if EverlootDB.tooltipHistory ~= false then lines[#lines + 1] = "Last sale · 2g 25s" end
    if EverlootDB.tooltipPaidNow ~= false then lines[#lines + 1] = "You paid 1g 90s · lowest now 2g 15s (scan)" end
    if EverlootDB.tooltipSources ~= false then lines[#lines + 1] = "Source · Quest reward" end
  end
  if EverlootDB.tooltipDisenchant ~= false then lines[#lines + 1] = "Disenchant estimate · 1g 70s" end
  if EverlootDB.tooltipLikelySales ~= false and mode ~= "compact" then lines[#lines + 1] = "Likely sold about 12 units around 14s 65c this week (your scans)" end
  if mode == "compact" then lines[#lines + 1] = "Hold Alt over an item for the full detail" end
  return "Sample tooltip · illustrative values\n" .. (#lines > 0 and table.concat(lines, "\n") or "No tooltip sections selected.")
end

function O.Refresh()
  for _, page in ipairs(O.pages or {}) do
    for _, box in ipairs(page.boxes or {}) do
      if box.row.choices then box:SetText(choiceLabel(box.row)) else box:SetChecked(O.IsOn(box.row)) end
    end
    if page.added then
      page.addedRows = O.AddedRows()
      for i, text in ipairs(page.addedRows) do
        if not page.added[i] then page.added[i] = words(page.content, "GameFontHighlight", page.branded and 12 or nil, "muted") end
        page.added[i]:SetText(text)
        page.added[i]:Show()
      end
      for i = #page.addedRows + 1, #page.added do page.added[i]:Hide() end
    end
    if page.tooltipPreview then page.tooltipPreview:SetText(tooltipExample()) end
    if (page.added or page.tooltipPreview) and page:IsShown() then page.layout() end
    if page.note then
      page.note:SetText(O.changed and "Changes apply after a reload." or ("Everloot " .. E.VERSION .. ". Changes apply after a reload."))
    end
  end
end

--- Every switch on every page.
function O.Boxes()
  local all = {}
  for _, page in ipairs(O.pages or {}) do
    for _, box in ipairs(page.boxes or {}) do all[#all + 1] = box end
  end
  return all
end

-- Native font objects match the surrounding game options.
words = function(parent, template, size, tone)
  -- Settings use native font objects; the standalone onboarding dialogs retain their styling.
  local W = E.Window
  if size and W and W.Text then return W.Text(parent, size, nil, W.COLORS[tone]) end
  local s = parent:CreateFontString(nil, "ARTWORK", template)
  s:SetJustifyH("LEFT")
  return s
end

local PAD = 8 -- inside the list of switches

--- One settings page: a heading, its introduction, its switches (and, with `added`, what the file holds) in a
--- scrolling list, and Reload now in the footer.
local function build(frameName, name, introText, rows, added, branded, actions, commands)
  -- A frame that can take a backdrop, for when the page is shown as a window of its own.
  local made, page = pcall(CreateFrame, "Frame", frameName, nil, "BackdropTemplate")
  if not made or not page then page = CreateFrame("Frame", frameName) end
  page.name, page.branded = name, branded and true or false
  local W = E.Window
  local function pageWords(parent, template, size, tone)
    return words(parent, template, branded and size or nil, tone)
  end
  if branded and W and W.Heading then
    page.crest, page.title = W.Heading(page, "Settings")
    page.crest:SetPoint("TOPLEFT", page, "TOPLEFT", 12, -10)
  else
    page.title = words(page, "GameFontNormalLarge")
    page.title:SetPoint("TOPLEFT", 16, -16)
    page.title:SetText(name)
  end
  local intro = pageWords(page, "GameFontHighlight", 12, "muted")
  intro:SetPoint("TOPLEFT", page, "TOPLEFT", 16, -46)
  intro:SetPoint("TOPRIGHT", page, "TOPRIGHT", -32, -46)
  intro:SetText(introText)
  page.intro = intro
  -- Top right: the same window /everloot report opens, a click away for a player who types no commands.
  local report = CreateFrame("Button", nil, page, "UIPanelButtonTemplate")
  report:SetSize(140, 22)
  report:SetPoint("TOPRIGHT", page, "TOPRIGHT", -32, -12)
  report:SetText("Report a problem")
  report:SetScript("OnClick", function() if E.Report then E.Report.Open() end end)
  page.report = report
  local reportNote = pageWords(page, "GameFontDisable", 12, "muted")
  reportNote:SetPoint("RIGHT", report, "LEFT", -8, 0)
  reportNote:SetJustifyH("RIGHT")
  reportNote:SetText("Something broken? Report it, no account needed.")
  page.reportNote = reportNote
  local selected, query, categoryLabels = "general", "", {}
  if branded then
    reportNote:Hide()
    intro:SetPoint("TOPLEFT", page, "TOPLEFT", 142, -46)
    local searchLabel = pageWords(page, "GameFontHighlight", 12, "muted")
    searchLabel:SetPoint("TOPLEFT", page, "TOPLEFT", 12, -47)
    searchLabel:SetText("Search settings")
    local search = CreateFrame("EditBox", nil, page, "InputBoxTemplate")
    search:SetSize(116, 22)
    search:SetPoint("TOPLEFT", searchLabel, "BOTTOMLEFT", 2, -4)
    search:SetAutoFocus(false)
    search:SetMaxLetters(64)
    search:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
    search:SetScript("OnTextChanged", function(self)
      query = (self:GetText() or ""):lower():match("^%s*(.-)%s*$")
      if page.layout then page.scroll:SetVerticalScroll(0); page.layout() end
    end)
    page.search, page.categories = search, {}
    for i, group in ipairs(O.GROUPS) do
      local category, caption = W.Control(page, group.name, 119, 24)
      category:SetPoint("TOPLEFT", search, "BOTTOMLEFT", -2, -8 - (i - 1) * 27)
      category:SetScript("OnClick", function()
        selected = group.key
        search:SetText("")
        search:ClearFocus()
        query = ""
        page.scroll:SetVerticalScroll(0)
        page.layout()
      end)
      page.categories[group.key] = category
      categoryLabels[group.key] = caption
    end
  end
  local scroll = CreateFrame("ScrollFrame", nil, page, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", intro, "BOTTOMLEFT", 0, -18)
  scroll:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", -32, 54)
  local content = CreateFrame("Frame", nil, scroll)
  content:SetSize(1, 1)
  scroll:SetScrollChild(content)
  if branded and W and W.Surface then W.Surface(scroll) end
  page.scroll = scroll
  page.content = content
  page.boxes = {}
  page.tooltipPreview = false
  for _, row in ipairs(rows) do
    local box = CreateFrame(row.choices and "Button" or "CheckButton", nil, content,
      row.choices and "UIPanelButtonTemplate" or "UICheckButtonTemplate")
    if row.choices then box:SetSize(row.choiceWidth or 70, 24) end
    box.row = row
    local label = pageWords(box, "GameFontHighlight", 13, "text")
    label:SetPoint("TOPLEFT", box, "TOPRIGHT", 4, -4)
    label:SetText(row.label)
    local text = pageWords(box, "GameFontHighlight", 12, "muted")
    text:SetPoint("TOPLEFT", label, "BOTTOMLEFT", 0, -2)
    text:SetText(row.text)
    box.label, box.description = label, text
    box:SetScript("OnClick", function(self)
      if row.choices then
        local value = O.Choice(row)
        for i, choice in ipairs(row.choices) do
          if choice == value then
            local nextChoice = row.choices[i % #row.choices + 1]
            if row.apply then row.apply(nextChoice) elseif row.mark then setMark(row, nextChoice) else EverlootDB[row.key] = nextChoice end
            break
          end
        end
        O.Refresh()
      else O.Click(row, self:GetChecked() and true or false) end
    end)
    page.boxes[#page.boxes + 1] = box
    if row.key == "tooltip" then
      page.tooltipPreview = pageWords(content, "GameFontHighlight", 12, "text")
      page.tooltipPreview:SetJustifyV("TOP")
    end
  end
  -- The command buttons (O.ACTIONS): a button, its name and what it does; a row with an input gets a box under it.
  page.actions = {}
  for _, row in ipairs(actions or {}) do
    local b = CreateFrame("Button", nil, content, "UIPanelButtonTemplate")
    b:SetSize(120, 22)
    b.row = row
    b:SetText(row.button)
    local label = pageWords(b, "GameFontHighlight", 13, "text")
    label:SetPoint("TOPLEFT", b, "TOPRIGHT", 8, -4)
    label:SetText(row.label)
    local text = pageWords(b, "GameFontHighlight", 12, "muted")
    text:SetPoint("TOPLEFT", label, "BOTTOMLEFT", 0, -2)
    text:SetText(row.text)
    b.label, b.description = label, text
    -- False, not nil: a frame's methods would answer for a missing field.
    b.input, b.inputHint = false, false
    if row.input then
      local made, box = pcall(CreateFrame, "EditBox", nil, content, "InputBoxTemplate")
      if not made or not box then box = CreateFrame("EditBox", nil, content) end
      box:SetSize(220, 22)
      box:SetAutoFocus(false)
      box:SetMaxLetters(500)
      box:SetScript("OnEnterPressed", function(self) row.run(self:GetText() or ""); self:ClearFocus() end)
      box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
      b.input = box
      b.inputHint = pageWords(content, "GameFontDisable", 12, "muted")
      b.inputHint:SetText(row.input)
    end
    b:SetScript("OnClick", function(self) row.run(self.input and (self.input:GetText() or "") or nil) end)
    page.actions[#page.actions + 1] = b
  end
  -- The Commands list: every command beside the control that does the same thing (O.CONTROLS).
  page.commandLines = false
  if commands then
    page.commandsHeading = pageWords(content, "GameFontNormal", 13, "text")
    page.commandsHeading:SetText("Commands and their controls")
    page.commandsIntro = pageWords(content, "GameFontHighlight", 12, "muted")
    page.commandsIntro:SetText("Every command has a button. Each line says where it is and what it is called.")
    page.commandLines = {}
    for _, c in ipairs(O.CONTROLS) do
      local line = pageWords(content, "GameFontHighlight", 12, "text")
      line:SetText(O.CommandLine(c))
      page.commandLines[#page.commandLines + 1] = line
    end
  end
  -- False, not nil, on the pages without it: a frame's methods would answer for a missing field.
  page.addedHeading, page.added = false, false
  if added then
    page.addedHeading = pageWords(content, "GameFontNormal", 13, "text")
    page.addedHeading:SetText("What you've added")
    page.added = {}
    page.addedRows = {}
  end
  if branded then
    page.noResults = pageWords(content, "GameFontHighlight", 13, "muted")
    page.noResults:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -PAD)
    page.noResults:SetText("No matching settings.")
  end
  local function matches(text)
    return text:lower():find(query, 1, true) ~= nil
  end
  local function displayed(group, row)
    if not branded then return true end
    if query == "" then return group == selected end
    return matches(row.label .. " " .. row.text .. " " .. (row.command or row.action or ""))
  end
  local function layout(_, width)
    width = math.max(1, width or scroll:GetWidth())
    content:SetWidth(width)
    local y = PAD
    if branded then
      for _, group in ipairs(O.GROUPS) do
        local active = query == "" and group.key == selected
        categoryLabels[group.key]:SetTextColor(unpack(active and W.COLORS.gold or W.COLORS.text))
        if active then intro:SetText(group.intro) end
      end
      if query ~= "" then intro:SetText("Search results") end
    end
    for _, box in ipairs(page.boxes) do
      local show = displayed(box.row.group, box.row)
      box:SetShown(show)
      if box.row.key == "tooltip" then page.tooltipPreview:SetShown(show) end
      if show then
        local captionWidth = math.max(1, width - 2 * PAD - (box.row.choices and ((box.row.choiceWidth or 70) + 6) or 38))
        if branded then
          box:SetPoint("TOPRIGHT", content, "TOPRIGHT", -PAD, -y)
          box.label:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y - 4)
        else
          box:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
        end
        box.label:SetWidth(captionWidth)
        box.description:SetWidth(captionWidth)
        y = y + math.max(32, 4 + box.label:GetStringHeight() + 2 + box.description:GetStringHeight()) + 12
        if box.row.key == "tooltip" then
          local preview = page.tooltipPreview
          preview:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
          preview:SetWidth(math.max(1, width - 2 * PAD))
          y = y + preview:GetStringHeight() + 16
        end
      end
    end
    for _, b in ipairs(page.actions) do
      local show = displayed("actions", b.row)
      b:SetShown(show)
      if b.input then b.input:SetShown(show); b.inputHint:SetShown(show) end
      if show then
        b:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
        b.label:SetWidth(math.max(1, width - 2 * PAD - 128))
        b.description:SetWidth(math.max(1, width - 2 * PAD - 128))
        y = y + math.max(26, 4 + b.label:GetStringHeight() + 2 + b.description:GetStringHeight()) + 8
        if b.input then
          b.input:SetPoint("TOPLEFT", content, "TOPLEFT", PAD + 8, -y)
          b.inputHint:SetPoint("LEFT", b.input, "RIGHT", 8, 0)
          b.inputHint:SetWidth(math.max(1, width - 2 * PAD - 236))
          y = y + 30
        end
      end
    end
    local commandsVisible = not branded or (selected == "commands" and query == "")
    if page.commandLines then
      page.commandsHeading:SetShown(commandsVisible)
      page.commandsIntro:SetShown(commandsVisible)
      for _, line in ipairs(page.commandLines) do line:SetShown(commandsVisible) end
    end
    if page.commandLines and commandsVisible then
      page.commandsHeading:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
      y = y + 20
      page.commandsIntro:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
      page.commandsIntro:SetWidth(math.max(1, width - 2 * PAD))
      y = y + page.commandsIntro:GetStringHeight() + 8
      for _, line in ipairs(page.commandLines) do
        line:SetWidth(math.max(1, width - 2 * PAD))
        line:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
        y = y + math.max(16, line:GetStringHeight()) + 2
      end
    end
    local addedVisible = not branded or (selected == "data" and query == "")
    if page.addedHeading then
      page.addedHeading:SetShown(addedVisible)
      for i = 1, #page.addedRows do page.added[i]:SetShown(addedVisible) end
    end
    if page.addedHeading and addedVisible then
      page.addedHeading:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
      y = y + 22
      for i = 1, #page.addedRows do
        local line = page.added[i]
        line:SetWidth(math.max(1, width - 2 * PAD))
        line:SetPoint("TOPLEFT", content, "TOPLEFT", PAD, -y)
        y = y + math.max(16, line:GetStringHeight())
      end
    end
    if branded then page.noResults:SetShown(query ~= "" and y == PAD) end
    content:SetHeight(y + PAD)
    scroll:SetVerticalScroll(math.min(scroll:GetVerticalScroll(), math.max(0, y - scroll:GetHeight())))
  end
  page.layout = layout
  scroll:HookScript("OnSizeChanged", layout)
  scroll:EnableMouseWheel(true)
  scroll:SetScript("OnMouseWheel", function(self, delta)
    local limit = math.max(0, content:GetHeight() - self:GetHeight())
    self:SetVerticalScroll(math.max(0, math.min(limit, self:GetVerticalScroll() - delta * 40)))
  end)
  local reload = CreateFrame("Button", nil, page, "UIPanelButtonTemplate")
  reload:SetSize(140, 24)
  reload:SetPoint("BOTTOMLEFT", page, "BOTTOMLEFT", 16, 16)
  reload:SetText("Reload now")
  reload:SetScript("OnClick", function() if ReloadUI then ReloadUI() end end)
  page.reload = reload
  local note = pageWords(page, "GameFontDisable", 12, "muted")
  note:SetPoint("TOPLEFT", reload, "TOPRIGHT", 10, -2)
  note:SetPoint("BOTTOMRIGHT", page, "BOTTOMRIGHT", -32, 16)
  note:SetJustifyV("TOP")
  page.note = note
  page:SetScript("OnShow", function() O.Refresh(); layout() end)
  -- A new frame starts shown, and the game's list shows a page only when it is picked: hidden until then, so
  -- every first visit runs OnShow and lays out and ticks the switches from the saved file.
  page:Hide()
  return page
end

--- Puts the page in the game's options: the Settings API, else the older interface options, else nothing
--- (/everloot options then shows it as a window). Returns how it was registered.
--- The one page with every switch: clients without categories and the standalone fallback.
local function single()
  return build("EverlootOptionsPage", "Everloot", O.INTRO, O.ROWS, true, false, O.ACTIONS, true)
end

--- One group's page: its switches, or, for Actions and Commands, the command buttons and the command list.
local function groupPage(group)
  return build("EverlootOptionsPage_" .. group.key, group.name, group.intro, O.RowsOf(group.key), false, false,
    group.key == "actions" and O.ACTIONS or nil, group.key == "commands")
end

--- A separate instance uses the same rows and command handlers without moving the game's settings panels.
function O.BuildWindow(parent)
  O.Register()
  local page = build(nil, "Everloot", O.INTRO, O.ROWS, true, true, O.ACTIONS, true)
  page:SetParent(parent)
  page:SetAllPoints(parent)
  O.pages[#O.pages + 1] = page
  parent.page = page
  page:Show()
end

function O.Register()
  if O.page then return O.how end
  if Settings and Settings.RegisterCanvasLayoutCategory and Settings.RegisterAddOnCategory then
    -- With sub-pages, Everloot is the overview and each group is a short page under it.
    local split = Settings.RegisterCanvasLayoutSubcategory ~= nil
    local page
    if split then
      page = build("EverlootOptionsPage", "Everloot", O.INTRO .. "\n\n" .. O.OVERVIEW, {}, true)
    else
      page = single()
    end
    local ok, category = pcall(Settings.RegisterCanvasLayoutCategory, page, "Everloot")
    if ok and category then
      O.page, O.pages = page, { page }
      pcall(Settings.RegisterAddOnCategory, category)
      O.category, O.how = category, "settings"
      if split then
        O.groupPages = {}
        for _, group in ipairs(O.GROUPS) do
          local sub = groupPage(group)
          local made, subcategory = pcall(Settings.RegisterCanvasLayoutSubcategory, category, sub, group.name)
          if made and subcategory then
            O.pages[#O.pages + 1] = sub
            O.groupPages[group.key] = sub
          else
            -- A page the game refused leaves its switches nowhere in the list: /everloot options then opens the
            -- one page with every switch, as a window.
            O.splitFailed = true
          end
        end
      end
      return O.how
    end
  end
  if InterfaceOptions_AddCategory then
    local page = build("EverlootOptionsPage", "Everloot", O.INTRO .. "\n\n" .. O.OVERVIEW, {}, true)
    if pcall(InterfaceOptions_AddCategory, page) then
      O.page, O.pages, O.groupPages, O.how = page, { page }, {}, "interface"
      for _, group in ipairs(O.GROUPS) do
        local sub = groupPage(group)
        sub.parent = "Everloot"
        if pcall(InterfaceOptions_AddCategory, sub) then
          O.pages[#O.pages + 1] = sub
          O.groupPages[group.key] = sub
        else
          O.splitFailed = true
        end
      end
      return O.how
    end
  end
  O.page = single()
  O.pages = { O.page }
  O.how = "window"
  return O.how
end

--- /everloot options: opens the page where the game keeps it, or as a window of its own.
function O.Open()
  O.Register()
  if O.how == "settings" and not O.splitFailed and Settings.OpenToCategory then
    local id = O.category.GetID and O.category:GetID() or O.category.ID
    -- The call returns nothing either way: the panel being on screen afterwards is the proof it opened.
    if pcall(Settings.OpenToCategory, id) and not (SettingsPanel and SettingsPanel.IsShown and not SettingsPanel:IsShown()) then return end
  elseif O.how == "interface" and not O.splitFailed and InterfaceOptionsFrame_OpenToCategory then
    -- The older frame needs two calls when it has not been opened yet this session.
    InterfaceOptionsFrame_OpenToCategory(O.page)
    InterfaceOptionsFrame_OpenToCategory(O.page)
    return
  end
  -- As a window: the overview holds no switches, so a split install shows the one page with every switch.
  if O.groupPages and not O.whole then
    O.whole = single()
    O.pages[#O.pages + 1] = O.whole
  end
  local page = O.whole or O.page
  if not O.windowed then
    O.windowed = true
    page:SetParent(UIParent)
    page:SetSize(620, 640)
    page:SetPoint("CENTER")
    page:SetFrameStrata("DIALOG")
    -- The Everloot window's dark panel and bronze edge; the game's dialog without the window file.
    local W = E.Window
    if W and W.Backdrop then
      W.Backdrop(page)
    elseif page.SetBackdrop then
      page:SetBackdrop({ bgFile = "Interface\\DialogFrame\\UI-DialogBox-Background", edgeFile = "Interface\\DialogFrame\\UI-DialogBox-Border",
        tile = true, tileSize = 16, edgeSize = 16, insets = { left = 4, right = 4, top = 4, bottom = 4 } })
    end
    local close = CreateFrame("Button", nil, page, "UIPanelCloseButton")
    close:SetPoint("TOPRIGHT", -4, -4)
    O.close = close
  end
  page:Show()
  O.Refresh()
end

-- Player names (the players module) are on in a new install (core.lua), which says so once in chat and in the
-- feature chooser. An install from before that release keeps its choice, and while the module is off it is asked once.
-- The question comes a few seconds after the first loading screen of a session, never in combat. Either answer,
-- or /everloot players on or off typed or clicked on this page, sets EverlootDB.playersAsked, and an install
-- that already has the module on is never asked. The question has no close button: it goes away with an answer.
O.PLAYERS_QUESTION = "Everloot can record player names for everloot.app. It is off until you choose.\n\n"
  .. "If you turn it on, it records the name, realm, race, class, level and guild of your own characters and of players "
  .. "you target, mouse over or group with, and the bosses your guild kills. Never where they are, their gear or what "
  .. "they do. It stays in your saved file until the upload page or the Everloot Desktop App sends it; then these "
  .. "characters can appear on everloot.app.\n\n"
  .. "/everloot players off turns it off and deletes the rows. Anyone can hide a character at everloot.app/players/opt-out. "
  .. "Everloot asks this once."
O.ASK_DELAY = 8      -- seconds after the loading screen, so the question does not land on top of it
O.COMBAT_RETRY = 15  -- seconds before trying again when the player is in combat

function O.PlayersAskDue()
  return EverlootDB.playersAsked ~= true and EverlootDB.toggles.players ~= true
end

--- The answer: on runs /everloot players on, as the switch does; off keeps the module off and says so.
function O.AnswerPlayers(on)
  if O.prompt then O.prompt:Hide() end
  if on and SlashCmdList and SlashCmdList.EVERLOOT then
    SlashCmdList.EVERLOOT("players on")
  else
    EverlootDB.playersAsked = true
    print("Everloot: player names stay off. /everloot players on turns them on.")
  end
  O.Refresh()
end

--- A question window in the Everloot window's look (its dark panel and crest heading), else the game's dialog with a
--- plain title. Returns the frame and the heading to place the text under.
local function dialog(name, width, subtitle)
  local made, f = pcall(CreateFrame, "Frame", name, UIParent, "BackdropTemplate")
  if not made or not f then f = CreateFrame("Frame", name, UIParent) end
  f:SetWidth(width)
  f:SetPoint("CENTER", UIParent, "CENTER", 0, 120)
  f:SetFrameStrata("DIALOG")
  f:SetClampedToScreen(true)
  f:EnableMouse(true)
  local W = E.Window
  if W and W.Backdrop and W.Heading then
    W.Backdrop(f)
    f.crest, f.title = W.Heading(f, subtitle)
    f.crest:SetPoint("TOPLEFT", f, "TOPLEFT", 12, -10)
    return f, f.crest
  end
  if f.SetBackdrop then
    f:SetBackdrop({ bgFile = "Interface\\DialogFrame\\UI-DialogBox-Background", edgeFile = "Interface\\DialogFrame\\UI-DialogBox-Border",
      tile = true, tileSize = 16, edgeSize = 16, insets = { left = 4, right = 4, top = 4, bottom = 4 } })
  end
  f.title = words(f, "GameFontNormalLarge")
  f.title:SetPoint("TOPLEFT", 16, -16)
  f.title:SetText("Everloot: " .. subtitle:lower())
  return f, f.title
end

local function buildPrompt()
  local f, top = dialog("EverlootPlayersPrompt", 440, "Player names")
  local body = words(f, "GameFontHighlight", 12, "text")
  body:SetPoint("TOPLEFT", top, "BOTTOMLEFT", 4, -10)
  body:SetWidth(400)
  body:SetText(O.PLAYERS_QUESTION)
  f.body = body
  local on = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  on:SetSize(120, 24)
  on:SetPoint("TOPLEFT", body, "BOTTOMLEFT", 0, -14)
  on:SetText("Turn on")
  on:SetScript("OnClick", function() O.AnswerPlayers(true) end)
  local off = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  off:SetSize(120, 24)
  off:SetPoint("LEFT", on, "RIGHT", 10, 0)
  off:SetText("Leave off")
  off:SetScript("OnClick", function() O.AnswerPlayers(false) end)
  f.on, f.off = on, off
  f:SetHeight(10 + 28 + 10 + body:GetStringHeight() + 14 + 24 + 16)
  return f
end

--- Shows the question when it is still due; in combat it tries again a little later.
function O.AskPlayers()
  if not O.PlayersAskDue() or (O.prompt and O.prompt:IsShown()) then return end
  if InCombatLockdown and InCombatLockdown() then
    C_Timer.After(O.COMBAT_RETRY, function() pcall(O.AskPlayers) end)
    return
  end
  if not O.prompt then
    local ok, f = pcall(buildPrompt)
    if not ok or not f then return end
    O.prompt = f
  end
  O.prompt:Show()
end

-- The feature chooser. A player who already has an auction addon, a raid helper or a minimap button bag can keep
-- them and use Everloot for some of its jobs, or only to collect data (player feedback, 2026-11-16). Each install is
-- asked once, new and upgraded alike, before the player-names question; /everloot setup asks again at any time.
-- "Choose myself" keeps every switch as it is and opens these pages. No answer touches the census, player names, the
-- addon list, the completion tracker or inventory snapshots: they keep their own consent, and turning them off deletes rows.
O.SETUP_INTRO = "Everloot does several jobs. Use all of them, or only the ones your other addons don't already do. "
  .. "The census, player names, the addon list, the completion tracker and inventory snapshots keep their own switches."
O.SETUP_UPLOAD = "The Everloot Desktop App sends what you collect after you log out or /reload, so you never upload "
  .. "files by hand. Download it at everloot.app/addon."
O.SETUP_PLAYERS = "Player names are on in a new install: the name, realm, race, class, level and guild of characters you "
  .. "see, for everloot.app's player pages. /everloot players off turns them off and deletes the rows; anyone can hide "
  .. "a character at everloot.app/players/opt-out. The completion tracker is also on in a new install: your own boss kills "
  .. "sync through the Desktop App for a linked character and show publicly on character and guild pages and rankings. "
  .. "/everloot completion off stops tracking and deletes its local rows. An older install keeps its choice."
O.SETUP_CHOICES = {
  { key = "everything", label = "Everything",
    text = "Item tooltips with prices and sources, the auction house tab, the Everloot window and minimap button, and your characters' gold." },
  { key = "collect", label = "Collect data only",
    text = "Records drops, vendors, recipes and the auction scans you start from its tab, for everloot.app. No tooltip lines, window, minimap button or helpers, so Auctionator and your other addons stay in charge." },
  { key = "choose", label = "Choose myself",
    text = "Keeps your switches as they are and opens the settings, one switch per feature." },
}
-- What each answer sets: `toggles` are module switches, `fields` top-level settings (O.ROWS).
O.SETUP = {
  everything = {
    toggles = { openworld = true, professions = true, mapbounds = true, auctions = true, window = true, farm = true,
      gold = true, roster = true, guild = true },
    fields = { scanPrompt = true, deals = true, sellCheck = true, sellPrice = true, merchantSell = true, minimapButton = true, tooltip = "full", tooltipMarket = true, tooltipVendor = true, tooltipHistory = true, tooltipPaidNow = true, tooltipSources = true, tooltipDisenchant = true },
    fields = { scanPrompt = true, deals = true, sellCheck = true, sellPrice = true, merchantSell = true, minimapButton = true, tooltip = "full", tooltipMarket = true, tooltipHistory = true, tooltipPaidNow = true, tooltipSources = true, tooltipDisenchant = true, tooltipLikelySales = true },
  },
  collect = {
    toggles = { openworld = true, professions = true, mapbounds = true, auctions = true, window = false, buttons = false, farm = false,
      gold = false, roster = false, guild = false },
    fields = { scanPrompt = false, sellCheck = false, sellPrice = false, merchantSell = false, minimapButton = false, tooltip = "off", autoVendor = false, mailCollect = false },
  },
}

function O.SetupDue()
  return EverlootDB.setupAsked ~= true
end

--- A setting's value as the addon reads it, defaults included.
local function current(key, toggle)
  if toggle then return EverlootDB.toggles[key] ~= false end
  for _, row in ipairs(O.ROWS) do
    if row.key == key then return row.choices and O.Choice(row) or O.IsOn(row) end
  end
  return EverlootDB[key]
end

--- Sets one answer's switches; true when one of them applies only after a reload.
function O.ApplySetup(name)
  local set, reload = O.SETUP[name], false
  for key, value in pairs(set.toggles) do
    if current(key, true) ~= value then reload = true end
    EverlootDB.toggles[key] = value
    -- Gold off deletes the lifetime statistics, as the switch says, whichever way it was turned off.
    if key == "gold" and not value and E.Wealth then E.Wealth.Withdraw() end
  end
  if E.Gph then E.Gph.FollowSwitch() end
  local live = {}
  for _, row in ipairs(O.ROWS) do live[row.key] = row.live end
  for key, value in pairs(set.fields) do
    if current(key) ~= value and not live[key] then reload = true end
    EverlootDB[key] = value
  end
  return reload
end

local function setupDone(f, reload)
  for _, part in ipairs(f.choiceParts) do part:Hide() end
  f.done:SetText(reload and "Saved. The rest changes after a reload." or "Saved.")
  f.done:Show()
  f.reload:Show()
  f.later:SetText(reload and "Later" or "Close")
  f.later:Show()
  f:SetHeight(48 + f.done:GetStringHeight() + 14 + 24 + 16)
end

--- An answer. Everything and Collect data only set their switches and offer a reload; Choose myself opens the pages.
function O.AnswerSetup(key)
  EverlootDB.setupAsked = true
  local f = O.setup
  if key == "choose" then
    if f then f:Hide() end
    print("Everloot: your switches stay as they are. /everloot setup asks again.")
    O.Open()
    O.AskPlayers()
    return
  end
  local reload = O.ApplySetup(key)
  O.changed = O.changed or reload
  print("Everloot: " .. (key == "collect"
    and "collecting data only. Item tooltip lines are off now; the window, the minimap button and the helpers go after a reload."
    or "every feature on.") .. " /everloot setup or /everloot options changes it.")
  O.Refresh()
  if f then setupDone(f, reload) end
  if not reload then
    if f then f:Hide() end
    O.AskPlayers()
  end
end

local function buildSetup()
  local f = dialog("EverlootSetupPrompt", 480, "Features")
  local intro = words(f, "GameFontHighlight", 12, "text")
  intro:SetPoint("TOPLEFT", f, "TOPLEFT", 16, -48)
  intro:SetWidth(448)
  intro:SetText(O.SETUP_INTRO)
  f.intro = intro
  f.choiceParts, f.choices = { intro }, {}
  local y = 48 + intro:GetStringHeight() + 14
  for _, choice in ipairs(O.SETUP_CHOICES) do
    local button = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
    button:SetSize(150, 24)
    button:SetPoint("TOPLEFT", f, "TOPLEFT", 16, -y)
    button:SetText(choice.label)
    button:SetScript("OnClick", function() O.AnswerSetup(choice.key) end)
    local text = words(f, "GameFontHighlight", 12, "muted")
    text:SetPoint("TOPLEFT", f, "TOPLEFT", 176, -y - 2)
    text:SetWidth(288)
    text:SetText(choice.text)
    button.description = text
    f.choices[choice.key] = button
    f.choiceParts[#f.choiceParts + 1] = button
    f.choiceParts[#f.choiceParts + 1] = text
    y = y + math.max(24, text:GetStringHeight() + 2) + 12
  end
  local upload = words(f, "GameFontHighlight", 12, "text")
  upload:SetPoint("TOPLEFT", f, "TOPLEFT", 16, -y)
  upload:SetWidth(448)
  upload:SetText(O.SETUP_UPLOAD)
  f.upload = upload
  f.choiceParts[#f.choiceParts + 1] = upload
  y = y + upload:GetStringHeight() + 10
  local players = words(f, "GameFontHighlight", 12, "text")
  players:SetPoint("TOPLEFT", f, "TOPLEFT", 16, -y)
  players:SetWidth(448)
  players:SetText(O.SETUP_PLAYERS)
  f.players = players
  f.choiceParts[#f.choiceParts + 1] = players
  local height = y + players:GetStringHeight() + 16
  f:SetHeight(height)
  -- After Everything or Collect data only: a reload applies what changed.
  local done = words(f, "GameFontHighlight", 12, "text")
  done:SetPoint("TOPLEFT", f, "TOPLEFT", 16, -48)
  done:SetWidth(448)
  local reload = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  reload:SetSize(120, 24)
  reload:SetPoint("TOPLEFT", done, "BOTTOMLEFT", 0, -14)
  reload:SetText("Reload now")
  reload:SetScript("OnClick", function() if ReloadUI then ReloadUI() end end)
  local later = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  later:SetSize(120, 24)
  later:SetPoint("LEFT", reload, "RIGHT", 10, 0)
  later:SetText("Later")
  later:SetScript("OnClick", function() f:Hide(); O.AskPlayers() end)
  done:Hide(); reload:Hide(); later:Hide()
  f.done, f.reload, f.later = done, reload, later
  --- Back to the three answers, for the next time it is asked.
  function f.reset()
    for _, part in ipairs(f.choiceParts) do part:Show() end
    done:Hide(); reload:Hide(); later:Hide()
    f:SetHeight(height)
  end
  return f
end

--- Shows the chooser when it is due, or always with `again` (/everloot setup); in combat it tries again later.
function O.AskSetup(again)
  if not (again or O.SetupDue()) or (O.setup and O.setup:IsShown()) then return end
  if InCombatLockdown and InCombatLockdown() then
    if C_Timer and C_Timer.After then
      C_Timer.After(O.COMBAT_RETRY, function() pcall(O.AskSetup, again) end)
    else
      print("Everloot: /everloot setup works out of combat.")
    end
    return
  end
  if not O.setup then
    local ok, f = pcall(buildSetup)
    if not ok or not f then return end
    O.setup = f
  end
  O.setup.reset()
  O.setup:Show()
end

--- The questions an install still owes, one at a time: the chooser first, then player names.
function O.AskNext()
  if O.SetupDue() then return O.AskSetup() end
  return O.AskPlayers()
end

E:RegisterModule("options", function()
  local how = O.Register()
  -- Only while a question is due, and only with timers: the game's loading screen ends at PLAYER_ENTERING_WORLD.
  if (O.SetupDue() or O.PlayersAskDue()) and C_Timer and C_Timer.After then
    local listen = CreateFrame("Frame")
    O.askFrame = listen
    listen:RegisterEvent("PLAYER_ENTERING_WORLD")
    listen:SetScript("OnEvent", function(self)
      self:UnregisterEvent("PLAYER_ENTERING_WORLD")
      C_Timer.After(O.ASK_DELAY, function() pcall(O.AskNext) end)
    end)
  end
  return "ready (" .. how .. "; /everloot options opens it)"
end)
