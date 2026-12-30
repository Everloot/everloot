# addon/: the Everloot collector

The in-game addon for WoW: Forever. It records what you see while you play (sightings, loot
windows, vendors, full auction-house scans you start, recipes, trainers, your own gold, the world
position of each zone you enter) into its SavedVariables file, shows `/ask` answers from the
Everloot Desktop App, and adds auction prices to item tooltips. It uses only the game's addon API and never
plays the character. Records match the upload contract (`packages/protocol`, see its `schema/records/`) field for
field.

**Status:** 0.3.48. Two new windows: `/everloot crates` prices the material bundles of the Waylaid Crates in your bags,
and `/everloot shuffles` shows what your learned recipes could turn a held material into and where selling pays most.
The Deals page has a Vendor list, and the Sell tab check warns when your price is far below this
house's normal price. A search with unreadable owners no longer saves a wrong "none listed". These changes passed
the automated tests only; live WoW: Forever verification of the exact release archive is pending.

Optional crafting prices can use Auctionator or TSM, with Everloot remaining the default. Only the source choice and explicit fallback setting are saved; external prices stay in memory and never enter observations, scan history or uploads. Their age and realm/house scope are unknown.

Neither adapter is verified on Forever 1.60.1 (interface 16001). Auctionator's documented v1 call comes from the author's README shipped with retail version 327, whose TOC does not list that interface; the [current version 354 source repository](https://github.com/TheMouseNest/Auctionator) returned 404 at verification. TSM's signatures come from the [archived official API documentation generated December 21, 2022](https://web.archive.org/web/20251203084633id_/http://api.tradeskillmaster.com/addon/); the live documentation's TLS certificate was expired, so it was not used. Both addons are absent from the Forever validation install and report unavailable (not loaded). Runtime API checks report unsupported or failing sources explicitly; they do not establish price age, market scope or compatibility.

## Run it

**Target Range** is off until you enable it under Esc > Options > AddOns > Everloot > General, or run
`/everloot range on`. The yard badge starts below your player frame.
It moves below a visible pet frame, or beside it if there is too little room underneath.
When the game supplies a checked distance, the badge shows rounded yards. Otherwise it shows an estimated
yard band, a bound, or `— yd` if the game cannot narrow it down. A filled green dot means most of the
checked attacks are in range. A hollow red dot means half or fewer can reach. The same dot appears on the
left of the selected enemy's visible nameplate, clear of the crowd-control icons the game stacks on its right.
Choose Left, Right or Top under "Range dot on the nameplate" in Everloot's General settings, or with
`/everloot range side left|right|top`.

Target Range starts with learned combat spells for your class. Once you have cast at least two different
attacks more than once in your last 12 casts, it checks the most-used attacks in that window. The badge
shows how many of your learned attacks reach the target, or the attack's name when tracking one; the dot
still follows the attacks you use most. Hold Shift and hover the badge to list every attack in and out of
range with its listed yards. The client
checks the active spells, so melee reach and talent changes apply. Cat and bear forms have their own defaults.
Recent casts stay in memory and reset when you change forms or specs.
Use `/everloot range check` to list the range the spellbook reports for each learned attack and whether the
attack reaches your selected enemy. Add an attack name, spell link, or ID to check one. The report marks the
attacks tracked by the badge. Some attacks can be checked live even when the spellbook lists no yard value.
Use `/everloot range spell <name, spell link, or ID>` to choose your own attack and
`/everloot range spell clear` to return to automatic selection. Hold Shift and left-drag the yard badge to
move it. `/everloot range move` can also unlock it when no enemy is selected. Run that command again to
lock it. `/everloot range reset` restores the default position. It saves only preferences and never uploads
range readings.

**Action bar cooldown numbers** is also in Everloot's General settings. It controls the game's
**Show Numbers for Cooldowns** setting under Action Bars, so both places reflect the same preference.
The countdowns appear on supported action buttons as soon as you turn it on.

Download the zip from everloot.app/addon, or build it from the repository root:

    python scripts/package-addon.py

That writes `web/public/downloads/Everloot-<version>.zip`. Extract `Everloot/` into the Forever
client's `Interface/AddOns/`, `/reload`, then run `/everloot status`. Login and `/reload` print one line (the
version, how many modules are on and off, any that could not start and any paused collection); `/everloot status`
lists every module and row count. Auction capture is on in a new
install (`/everloot auctions off` turns it off). At the auction house, open the **Everloot** tab and click
**Scan prices** (or type `/everloot scan`) for a full scan. If the tab row is full, look for **Everloot** on the
next row. Full scans run at most once every 15 minutes, read in chunks, summarised per item,
and the last three scans per realm kept. Nothing scans without that click. The tab shows the cooldown,
whether the last scan is saved, a **Save scan** button that reloads the UI, and a price lookup with the tooltip's lines.
When the game gives no realm name, the scan is saved for that character and stays out of uploads. If the tab cannot be
added, a **Scan prices** button takes its place. The searches you make in the game's Buy tab also count: each complete
result refreshes this house's price for that item on this computer (listings, units, lowest ask and value, with the
time you saw it), so the profession window, the Sell-tab check, Deals and the tooltips move as you search, without
waiting for the next scan. A result with a listing the game does not mark as yours or not changes nothing. Those rows stay out of uploads and leave first once a house holds 2,000 of them. The list of your
installed addons is off until `/everloot addons on`; it is sent only from the upload page, after
its preview. `/everloot addons off` stops it and deletes every recorded addon row.

A replication scan that cannot start or times out now tries a **partial price sample**, when the client's
search APIs are available. It reads actual item/commodity search rows for at most 20 browse keys and 40
requests, paced at least one second apart and within 90 seconds of starting. It stops when the house closes
or auctions are disabled. Empty attempts refund the cooldown; successful samples retain it. The sample is
not a full-market snapshot and does not populate the full-scan cache. Before a sample stores, only the newest
earlier sample of that realm stays in the file, so samples do not fill the per-kind row cap.

Profession observations retain the API's recipe ID and learned flag when available. A client with a
complete-list reader uses it; otherwise the status explicitly says **filtered recipe list**. The addon never
changes the player's filters. Up to 500 recipes are read in chunks; reaching that cap is reported. Only learned
recipes are written (the status counts the others). For each recipe and colour the file keeps the lowest and the
highest rank it was seen at: the highest is written when the colour changes, or at the first logout or reload on a
new UTC day, so levelling a profession adds a few rows per recipe, not one per skill point or per reload. Disabling professions stops queued chunks.
Tooltip prices show the item's newest public observation day, and warn when it or the price file is old. Community values are one auction house's: the character's faction house, or the open
auctioneer's (a goblin house is the neutral one), named on the line; another house's price is never shown, and an older
price file keyed by realm alone is not read, since its values may mix both factions: with the 0.1.21 Desktop App release
or earlier the tooltip says so instead of showing a price, and the 0.3.22 addon release or earlier finds no community price in a newer
file. Update the addon and the Desktop App together, let the app refresh prices, then `/reload`; drop rates and sources
keep working throughout. They are recorded asking-price
estimates, not live listings or guaranteed sale prices. Your own latest scan of each house is kept per realm and house
(`EverlootDB.houseScans`); a scan whose auctioneer could not be read says its house was not
recorded. It shows in tooltips, with that note, only while it is newer than this house's own scan; the Buy
card, Deals, crafting costs and gold per hour never use it for a house it may not belong to.
In the auction house's Sell tab, a line under Post compares what the listing brings in after the house's cut with
what a vendor pays now: red when the vendor pays as much or more, amber when the gain is no larger than the deposit
lost on an unsold auction, or when this house's current market value after the cut is below the vendor price, and a
note when the disenchant estimate's materials beat both. Stale, thin or incomplete prices say nothing. It also warns
when your price is at least 40% below this house's normal price, as it is after matching one very cheap listing. The
normal price is the other listings without the cheap ones, or an earlier day's shared price or scan of yours, and the
line names it with its age. For weapons and armor only the listings count: older prices are kept per item, not per
version. When much of the stock is near your price it says nothing; when there is no normal price
it says "No normal price to compare" beside the lowest competing ask. It reads
Blizzard's own sell window and never changes a price or posts; Esc > Options > AddOns > Everloot > Auction House
turns it off.
The Everloot tab's **Vendor these** button lists the bag items this house pays less for than a vendor, by its current
market values after the cut, or for so little more that the shortest auction's deposit cancels the gain; items are
grouped across stacks, with what vendoring and posting them would bring. It is a list only: nothing is sold or posted.
In Blizzard's **Sell** tab, select an item and open **Presets** beside Post. The window sits beside the form and says
what it is for. Save more than one quantity, price each (typed as coins, like 14s 65c) and duration for the same item;
a preset left unnamed is named from its values. Use the arrows to select one, **Update** to edit it, or **Delete**
to remove it. **Fill the Sell form** writes the preset into the game's form for you to review; you still press Create
Auction. The preview shows proceeds after the current house's cut, the deposit at risk, and a same-house asking price
when one is available. Presets stay on this computer.
Two helpers are on in a new install, each with its own switch. In the Sell tab, once the house's search has answered
with none of the item listed, and only while the game's own setting to fill in auction prices is on and no starting bid
was typed, Everloot replaces Blizzard's default (a multiple of the vendor price) with this house's current market value, rounded
down to whole silver where the house takes no copper, and only when posting at it beats a vendor by more than the
deposit; a matched listing and a price you typed are never changed, and posting is always your own press of Post. If
the game ever blocks an action and blames Everloot while such a price is in the box, the fill turns itself off and says
so in chat. At a
merchant, a button under the window sells up to 12 stacks per press (what the buyback tab can undo) of items a vendor
pays more for than your auction house after its cut; items on a shopping list are kept, and greys stay with Blizzard's
Sell All Junk button.
Below the prices, the tooltip shows where the item drops when three installs looted the source: each rate as
a percentage beside its loot-window count, with a date only for old uploads, from the drop rates the Desktop
App writes into the same `EverlootPrices` file. Once that file is in the game, a missing price or drop source is
said in one muted line; nothing is written to your SavedVariables. Without the file, tooltips carry no community line,
and the first item tooltip says once per install, in chat, that community prices come from the Everloot Desktop App
(everloot.app/addon). `addon/tests/drops_contract.py` holds the rules.
Nothing in the addon calls a buy, bid or post API; `addon/tests/market_contract.py` traps them.

Price tooltips use separate label/value rows with native coin icons. Community market, minimum and historical
values stay distinct from your own scan; the vendor sell price appears beside them when the client knows it.
Your scan's detail line names which of your characters made the scan and which auction house it read
("by Name · Horde house"), or says "this character only" for a scan kept on one character; a search line names
the character that searched. Scans and searches saved before 0.3.45 show no name.
The amounts are per unit. The header names your realm in its short form ("Realm 4 PvP" for "CAMWOW US1 Realm 4 PvP"),
with its ruleset (PvP, PvE, RP, RP-PvP, Hardcore) split off the name in its own colour, as the realm list shows it;
drop rates and their windows share the value column. While the Detail setting is Compact, or at the auction house
where the block is kept short, the header says "Alt for full": hold Alt over the item for the whole block. A source you have met is named as your client showed it ("Drops from Defias Bandit"), read
from your own sightings and loot in the saved file; one you have not met keeps its id ("NPC 116"). Listed units, reporters and the public day share one muted line; stale-data warnings remain visible.
At the auction house, hold Shift over an item for what likely sold near its price this week: units that left between
two of your own full scans of this house within 48 hours, counted at the earlier scan's lowest ask. It is an estimate
(an expired listing counts as sold, a new listing hides a sale), never the house's records, under the switch
"Likely sales in tooltips"; the Market table's item history draws the same as a seven-day heat map, and a paid sale
in Gold compares with the market low your scans saw that day. These rows stay on this computer.
`/everloot price` prints the same amounts as plain text. Disenchant estimates come only from disenchants players
recorded (see the disenchant row below); the addon never guesses them from an item's color or type.

Between the prices and the sources, the tooltip shows your own history with the item, read from the gold ledger
in your saved file for your characters on this realm: the day and price per unit of your last sale, the average
sale price per unit and the units sold over the ledger's last 90 days, and sales from the last two days whose
mailbox letter you have not taken yet (sold, no price until the letter). The average paid shows only for a
purchase whose ledger entry names the item and its count: a buyout keeps the item's name from the listing's link
(or the auction house's name for it) and the count from the search results you bought from, and a commodity
purchase keeps the item and quantity you confirmed. An item you never sold or bought gets no history line,
never a zero. The ledger is indexed by item once and again only after it changes, so a hover reads one entry.
Nothing new is recorded or uploaded for it.

### Ask about an item's price

- For an immediate answer from the files already in game, type `/everloot price` followed by a
  shift-clicked item link or item id. This works away from the auction house too. Your own scan can
  supply a value before the community has enough observations.
- For an online recorded-market answer, type `/ask price` followed by an item link or id. New questions
  include your current realm; you can name another explicitly, for example `/ask price 2589 on Nightslayer`.
  An item name works when Everloot can resolve it uniquely. Otherwise, the answer asks for an item id.
- Keep the Desktop App running with Ask enabled. `/reload` or log out to write the question; after the
  app processes it, `/reload` again to load the answer. This is a file bridge, not live in-game internet access.
  If a later load still has no answer for a question, the addon says once that no answer arrived and to open the
  Desktop App with Ask turned on (everloot.app/addon), then `/reload`. The question stays saved until it is answered.
- Price questions need no AI model key. Answers identify the realm, all-house scope, recorded values,
  observation day and missing data. A missing local cache row does not prove the website lacks a price;
  the local community file holds at most 2,000 items. Full history is on everloot.app/tools/auctions.

Each scan records your faction (`faction`) and which house it read (`house`): Alliance or Horde from the
auctioneer's faction, Neutral for a goblin house whose auctioneer has none, and nothing when the client
gives no auctioneer to read. The game files list separate Alliance, Horde and Blackwater (neutral) houses
with different cuts, so the site keeps a market per house next to the realm-wide one.

The first visit prints one introduction in chat explaining scanning; there is no floating popup or recurring
reminder. `/everloot scanprompt off` hides that introduction (the tab and `/everloot scan` still work).
With scans off, the first visit instead explains how to opt in. The scan action shows **Scan prices**,
**Scanning...** or **Ready in M:SS**, and is disabled while busy or cooling down. Last-scan age and saved-file
status remain in the tab. The tab and settings use native WoW fonts, gold headings and standard controls.

### Crafting profit and recipe plans

Everloot's own crafting calculator, shared by every view below: one price policy (a scan of this house under a day
old, with any item you searched since carrying its search result instead, labelled "seen 12 min ago"; then the price
file's market value; then a vendor's price when a vendor you visited sells one unit for less) and
one profit formula. Profit and margin are per craft; margin is profit divided by materials cost. A reagent without a
price is unpriced, never zero, and so is any total or profit that needs it. An unknown output count gives no sale.

- **Profession window.** Under the selected recipe: material cost and estimated profit. Hover **Details** for
  current price context and your paid AH receipts for the finished item over the last 24 hours. Receipts from your
  characters on this realm count when you collect the mail. Click for the reagent and price breakdown.
  Recipe rows get a short signed profit tag. The Everloot tab under the window's own profession tabs (with the crest
  in it; a **Profit** button in the header on a client whose window has no tab column) opens the compact list beside
  the window, drawn as one of the window's inset panels, with sorting, filters, prices and tag formats under
  **Options** and page arrows in its footer. The list remembers whether it was open and moves to a free side when the
  Auction House opens. If neither side fits, it folds away and comes back when there is room. Drag its title to move
  it; it never stays over the window itself, and a right-click on the tab resets the position. Clicking a recipe
  opens it in the game's own list.
- **Search auction house.** With the auction house open, the button under the selected recipe searches the crafted
  item and every reagent for the chosen count, one at a time as the house allows, and opens the Everloot tab's
  Shopping list page on a list named after the recipe: the crafted item first, tagged with what the crafts make, then
  the reagents. Each row shows the lowest ask and how many are listed; the line under the results says what the
  materials cost, what the craft sells for and the profit after the house's cut, or why there is no profit to show.
  Each reply also refreshes this house's seen price for the item, so the recipe panel's cost and profit follow the
  search. The button's hover says why it cannot send: the house is closed, a scan is running, the client has no
  search, or a reagent is not known.
- **Sell: AH / Sell: vendor.** One choice for every view. AH subtracts this house's cut (5%, 15% at the Neutral
  house). Vendor uses the game's sell price for the finished item; a vendor's purchase price is never used as a sell
  price, and without a sell price vendor profit is unavailable.
- **Buy or make.** Buying every reagent is the default. The cheapest route also considers recipes this character has
  proven it knows (read from its own profession window), by item and recipe ID, in whole crafts: three bolts from a
  two-bolt recipe take two crafts and leave one over, and the leftover is not counted as sold. Variable yields plan on
  the minimum. Cycles, unknown or ambiguous reagents and another character's recipes are never used as cheaper
  routes, and the plan says why. A recipe with no cooldown recorded in the game files for the running build
  (1.60.1.71139) is assumed to have none; encrypted file blocks and server changes are not covered by that data. A
  recipe with a cooldown counts only for the crafts this character's profession window reports ready now (its charges,
  or one), shared with recipes of the same cooldown category; on another build no recipe route is used.
- **Recipe plans.** In the profession window choose a count with **-** and **+**, press **Add to shopping list** to
  preview what you still need, and press **Confirm** to save it to the Shopping list page's **Planned reagents** at
  the auction house. Saving the same recipe again replaces its count; 0
  removes it. A plan keeps the full requirement; what is still needed is worked out each time from this character's
  bags, read fresh and never saved (bank, mail and other characters are not counted). Owned materials lower what you
  buy, not the materials' value in the profit.
- **At the auction house.** **Shopping list**, then **Planned reagents**, lists each planned reagent as Still need
  (after this character's bags), Full amount, Market, Found here and In bags, under a sentence that says what the
  bags count covered. **Buying plan: buy all / Buying plan: cheapest** is saved with this character's plans.
  **Search next needed** opens Blizzard's Buy search for the next item still needed, one item per press, under the
  same throttle and scan rules as the lists, and **Open in Buy** on a row does the same for that reagent.
  **Previous character** and **Next character** show another character's plan, in full and never searched.
  **Back to lists** returns to the manual lists, which stay separate and keep their own counts.
- **Shuffles.** `/everloot shuffles` (**Settings > Actions > Open shuffles**) works the other way round: pick a
  material in this character's bags and it lists what the learned recipes could turn it into, up to four crafts in a
  row. Each step shows how many crafts, units left over, extra materials at their price (even when held), the sale
  after this house's cut and the difference from selling now, and the **best stop** is the highest known gain. A step
  with a missing or old price, an unknown result or a cooldown that is not confirmed shows its reason and is never the
  best stop, nor is anything after it. Prices here are Everloot's own scans and community prices, plus merchant prices
  this character saw; other addons' prices carry no date, so they are not used. Conversions that are not a recipe are
  not included. A weapon or armor, or an item whose class the client does not give, gets no auction, vendor or
  disenchant value here: one item ID can have several versions, and neither a saved price nor a saved recipe says
  which one it means. While a craft makes or uses one, no best stop is named. Nothing is saved.
- **Trainers.** A trainer recipe's hover, and **Ranks and trainers**, show its estimated profit and how many crafts
  repay the training cost, only with the recipe's exact spell ID, a complete schematic and a positive profit.
- **Prices from other addons.** Auctionator or TSM can be chosen as the auction price source, with an explicit
  Everloot fallback; see the note under Status. Neither is verified on Forever.

All of this is local and display only. Recipe knowledge (`craftingKnown`), recipe plans (`craftingPlans`), own-scan
depth and history, and merchant unit prices you saw as this character on this build (`vendorUnitPrices`, kept 14 days)
stay in your saved file and are never records or uploads. Bag counts and other addons' prices are not saved. Nothing
here buys, posts or crafts. It is off while the Everloot window is off (Collect data only). While CraftProfit is
loaded it starts off for a character until you turn it on (**Profit in the profession window** in the settings, or
**Show Everloot here**); your choice wins.

Not included: market sold-per-day figures, confirmed sale prices, crafting with another character's recipes, bank,
mail or alt inventory, automatic buying or crafting, and any paid price service.

### Crafting market changes

In the Everloot window's Professions view, **Crafting costs** keeps each recipe's cost, value and estimated
profit beside a Scan indicator. Its arrow shows the product's min-buyout direction; the bars show up to three
kept scans, oldest first. Hover a recipe for its min-buyout percentage and units-listed change since the previous
scan of this house, the scan interval and older scan's age, the price file's market value vs its 60-day median,
and the price swing across those sources. These are listing changes, never sales. Missing prices stay unknown;
one scan asks you to scan again later. Green points up, gold points down, and a dash means no direction is known.

While the shared price file is still being checked after a login or reload, this page, the profession window's
Everloot list and the recipe tooltips show no cost, profit, ranking or profitable-only result that needs a market
price. They say prices are being checked and count again by themselves when the check ends, also when the file is
damaged or missing. Dated scan quotes on the Buy card and in tooltips stay.

### Shopping lists

**Shopping list**, at the top right of the Everloot tab at the auction house, swaps the scan controls and the price
lookup for the Shopping list page; **Price lookup** swaps back. The page says what it is for, then a search row:
**Search term** (type an item's name or id, or shift-click an item into it), **How many**, **Most to pay each
(optional)**, **Search** and **Add to list**. Your lists are on the left, the chosen list's items under its name as
"item ×count". Click a list to choose it; **Rename** and **Delete** (a second press confirms) act on the chosen list,
**Remove** on an item, and **New list** under the lists makes one from the name box. Click an item to put its numbers
in the search row and press **Save changes**. A list can also be filled from the Everloot window: **Professions**,
**Crafting costs**, choose a recipe and a count, then **Add to shopping list** adds its reagents to the active list
(a reagent name seen with two item ids is skipped and said). The results are on the right as Price, Name and
Available: **Search** with a term searches that one item now; with the term empty, or with **Search list**, every
item of the chosen list is searched one at a time as the house answers, and the footer counts the answers. A price at
or under your max shows in green, one over it in red. Hover a result for what you want, your max and the price file's
market value; click it to open the item in Blizzard's Buy screen, where you choose the listing and confirm the
purchase with Blizzard's usual controls (a client without that handoff searches the item from the page instead).
Each complete search also refreshes this house's price for the item on this computer (see Run it). A line under the
search row says when the price file was built and which auction house its values are for.
Lists are kept in your saved file only, never uploaded: up to 10 lists of 50 items each, and
the page says so. Wanted counts are your own numbers; your bags and bank are not read for manual lists.
A recipe's **Search auction house** fills a list named after the recipe (see Crafting profit and recipe plans).
**Planned reagents** switches the page to this character's recipe plans and leveling materials, and **Back to lists**
returns; the lists and the plans are searched separately and never merged.

## Commands

Every command the addon answers. This table is the source for the in-game help line (`core.lua`) and the
guide at everloot.app/docs/guides/addon; `addon/tests/commands_contract.py` fails when the three drift.
`/everloot` on its own opens the planner workspace.
Every command has a button too: the Settings' Actions page holds the buttons for the commands that had none
(setup, status, version, where, bag check, Disenchant Review, Waylaid Crates, Shuffles, link, ask and the talent checks), and its Commands
page lists each command beside the control that does the same. `scripts/check_controls.py` fails when a command has none.

| Command | What it does |
|---|---|
| `/everloot window` | Opens or closes the Everloot window (left-click on the minimap button does the same). |
| `/everloot options` | Opens the settings (right-click on the minimap button does the same): an Everloot overview with seven pages under it in the game's AddOns list: General, Tooltips, Auction House, Helpers and Data Sharing, one switch per module, then Actions and Commands. |
| `/everloot setup` | Asks again which features to use: Everything, Collect data only or Choose myself (see Choosing features). |
| `/everloot planner [talents\|raid]` | Opens the planner workspace on the named tab, where a website plan is pasted and imported. |
| `/everloot buttons on\|off` | Gathers other addons' minimap buttons into the Everloot button, or leaves them on the minimap; `/reload` to apply. |
| `/everloot status` | Prints the version, each module and how many rows it holds, any paused collection, and a realm line: the realm as the addon files it, how it is shown, the server id and where the name came from. |
| `/everloot version` | Prints the addon version. |
| `/everloot auctions on\|off` | Auction scans, on in a new install; `/reload` to apply. Off keeps the Everloot tab for lookups and lists; only scanning stops. |
| `/everloot live-gold on\|off` | Try a local balance feed for Desktop Chat for this session. Requires Gold and the game's logging API. Defaults to off after logout or reload. |
| `/everloot flight on\|off` | The flight path bar, on by default; off hides it immediately, on after a reload. Confirmed arrivals teach the median of the last three times per route and realm, kept locally. Before a route's first arrival, the time is InFlight's measured time for the whole route (`modules/flight_times.lua`, MIT, 880 routes), else the sum of its hops' lengths in the game files (`modules/flight_data.lua`) at 30 yards a second, the speed those measured times give. Forever's Frequent Flier perk (flights 20% faster) is read at takeoff: the bar and the tooltips scale for the character flying, and the times a character with the perk teaches are kept at the plain speed, so the realm's other characters are not told a short time. Past its estimate the bar says how long over it is. On a confirmed landing the crest fills green for a moment; the flight map's destination tooltips show the same time. |
| `/everloot scan` | At the auction house, starts a full scan, like the **Scan prices** button; at most one every 15 minutes. |
| `/everloot scanprompt on\|off` | The once-per-install chat introduction at the auction house; the button and `/everloot scan` still work with it off. |
| `/everloot deals [on\|off]` | Opens the Deals page of the Everloot auction tab: items in your latest scan at least 40% under this house's market value, saving 10s or more each after the cut. One more list on the page: Vendor (a merchant pays at least 1s more than the buyout; weapons and armor are left out and counted, because a scan does not say which version a price belongs to). `on\|off` shows or hides the page after a `/reload`. |
| `/everloot vendor on\|off` | At a merchant, sell grey items and repair with your own gold; never the guild bank. |
| `/everloot mail on\|off` | The **Collect all** button at the mailbox, for auction letters only. |
| `/everloot where [item link\|item id\|NPC name]` | Lists drops, vendors and NPC locations from your own saved sightings only. Shift-click an item link, give its id, or an exact NPC name (case-insensitive). Counts are recorded loot windows, not item quantities or drop rates. |
| `/everloot price [item]` | Prints the price of an item from the files already in the game: shift-click the item into the command, or give its id. |
| `/everloot bagcheck [bags\|bank]` | Copies item IDs and quantities on request with Local inventory snapshots enabled. Open the bank to copy bank contents. Paste the code at `everloot.app/tools/bags/value`. |
| `/everloot gph [start\|pause\|stop\|reset\|show\|hide\|cut on\|off\|history\|farm]` | Gold per hour: start, pause or stop a session, reset it, show or hide its window, take the 5% auction cut or not, or list the last five. The sessions stay in your file. `farm` opens and closes the farm helper: the session with one start and stop button, suggested farms, and your own ore and herb spots. |
| `/everloot addons on\|off` | The installed addon list, off until enabled; off deletes every recorded addon row. |
| `/everloot completion [on\|off]` | The completion tracker, on in a new install; older installs keep their choice; bare reads now, off deletes every row it wrote. |
| `/everloot tracker [on\|off]` | The profession cooldown tracker panel under the minimap: bare shows or hides it, `on` and `off` set it. The same as **Cooldown tracker** on the window's Professions page. |
| `/everloot report` | Opens the **Report a problem** window: the addon version, client build, realm, faction, class and level, which parts loaded and the open page, in a box to copy (never a character name). Paste it into the form at everloot.app/report, which needs no account. The same as the **Report a problem** button on the Settings page and on the Home page. |
| `/everloot training` | Opens **Class training**: the skills your class trainer listed that this character can train at its level and doesn't know yet, their total cost and the trainer you last saw. Visit your class trainer once first. After a level-up the window opens by itself once combat ends. Turn it off under **Class training after a level-up** on the Helpers settings page. |
| `/everloot census [on\|off]` | The census, on in a new install; bare says whether it is on and how many rows it holds, off deletes them. |
| `/everloot players [on\|off]` | The players module, on in a new install; bare says whether it is on and how many characters it holds, off deletes them. |
| `/everloot pulls [on\|off]` | Boss pull summaries, in the builds that carry them; bare says whether it is on, off deletes every pull. |
| `/everloot link [code\|clear]` | Links this character to your everloot.app account with the code the site shows; bare counts the links, clear deletes them. |
| `/everloot selftest` | Checks the talent calls the addon relies on and prints PASS, FAIL, SKIP and INFO lines. |
| `/everloot talents` | Prints your talent build per spec group, with a share code. |
| `/everloot plan [share code\|number\|hide\|clear]` | Loads a talent plan from a share code or from your saved list by number and shows it beside the talent window; bare reopens the panel, hide closes it, clear forgets it. |
| `/everloot raid [code]` | Lists the raid buffs missing from each group; code gives a link that opens the raid in the site's raid builder. |
| `/ask <question>` | Stores a question of up to 500 characters; the answer shows in chat after `/reload`, once the Desktop App has fetched it. |

## NPC and quest facts

When you target an NPC the addon also notes its creature type and rank, and when you accept a quest it
records the quest's title, level, quest log header (category), suggested group size, tag, giver, objectives, the
item that starts it when one does, and your faction (Alliance or Horde, no name). When you turn it in, the row
also carries the experience, money and reputation the turn-in gave.

For the world map, an NPC window (merchant, gossip, quest, trainer, flight map, bank, auction house, stable,
innkeeper) records where you stand as that NPC's place (`positionKind = "interaction"`) with a `role` for the
service, once per NPC, role and zone. Targeting still records `positionKind = "player"`, which never becomes a
pin. Looting an object adds where you stand (`mapId`, `x`, `y`), a `gatherKind` (herb, ore, chest, fishing,
other) from the spell you cast just before (`UNIT_SPELLCAST_SENT`) and the object's name from that cast's
target (`sourceObjectName`). A herb, ore or skinning window also carries your own rank in that skill
(`gatherSkill`), from the game's profession book, plus the rank bonus from race and gear (what a node's requirement is checked against); when the client cannot give it,
the row has none. From 0.3.30 a kill's loot window also carries where you looted the corpse (`mapId`, `x`, `y`), so the
site can tell which zone a mob is farmed in; inside an instance, or when the game gives no position, it carries none.
A kill's loot window with nothing in it is recorded too, so drop rates count the
corpses that dropped nothing: the game names no source for an empty window, so the addon takes the one dead
creature you could loot among the units you interacted with, pointed at or targeted, and writes a loot row with no
items and no coin (`sourceEvidence = "empty-window"`), once per corpse. Two different dead creatures there, a
corpse tapped by someone else, an empty container, fishing or a skinning or pick-pocket cast record nothing.
Trainer rows carry `trainerNpcId`. Targeting rows are kept once per NPC, zone and
spot (rounded to 1 on the 0..100 scale). Window rows and object loot rows each have their own 2,000-row cap,
apart from targeting rows and creature loot, so `/everloot status` can show `npc_sighting (targeting)` paused
while windows still record. A rare or a treasure the minimap shows (`C_VignetteInfo`) is recorded at its own
position, as the vignette API gives it: a creature as an `npc_sighting` with `positionKind = "vignette"` (its own
share and cap), a game object as an `object_sighting`, once per vignette, zone and spot. Zoning into a dungeon or
raid records an `instance_entrance`: the instance from `GetInstanceInfo` and where you stood outdoors when the
loading screen started (`PLAYER_LEAVING_WORLD`), once per instance and zone; a dungeon finder teleport records
none. A boss fight's end inside one (`ENCOUNTER_END`) records an `encounter`: kill or wipe, difficulty, group size
and the bosses' creature ids when the client sends them, and with `ENCOUNTER_START` seen, when the pull started and how
many seconds it took. Each dungeon or raid run with a boss pull is one `instance_run` row: when you entered and left,
the first pull, the last kill, pulls, kills and wipes, and the bosses killed. A run survives a reload, a corpse run or a
trip out; it ends after 30 minutes outside, in another instance, at the game's reset line, or when a boss it already
killed is pulled again; only time outside counts toward the 30 minutes. No names
(`docs/design/specs/2026-11-02-pull-and-run-records-design.md`). The start, length and runs, like the boss pulls below,
wait on `E.RUN_RECORDS` in `core.lua`: off until the release that ships them, so a nightly writes encounter rows as
before. None of these has run in the Forever client yet. Forever's client uses the modern UI: on launch night 0.3.16
recorded no quests and no vendors, because `QUEST_ACCEPTED` carries only the quest id there and the old
`GetQuestLogTitle` and `GetMerchantItemInfo` are missing. Quests are now read with `C_QuestLog.GetLogIndexForQuestID`
and `C_QuestLog.GetInfo`, and vendor prices with `C_MerchantFrame.GetItemInfo`, as the build's API documentation and
its own merchant window do; clients with the old calls keep them. A call that is missing or returns something
unexpected records nothing for that field. The site shows each value only after 3 installs agree.

When the game shows you an item's tooltip, `modules/itemfacts.lua` records the numbers the game files do not
hold: armor, block, damage per second, each stat and each resistance, one `item_fact` row per line with the item
id, the number and the client build. It reads them with `GetItemStats` on the plain item from `GetItemInfo`, so
an enchant or a random suffix on your copy never counts, and a tooltip whose GUID is not an item's records
nothing. Each item is read once per client build; an item with no numbers is read once per session and not kept.
It follows the open-world toggle and shares the 2,000-row cap. Not yet run in the Forever client.

## Gold per hour

`/everloot gph start` begins a session and opens a small window you can drag; `gph pause` stops the clock
(`gph start` resumes), `gph stop` saves the session, `gph reset` throws it away, `gph show` and `gph hide`
open and close the window, `gph history` prints the last five, `gph cut on|off` sets the auction cut.

- It counts, while running: items you loot (the game's "You receive loot" lines, so other players' loot,
  quest rewards, purchases and crafts are left out), money you loot or get as your share of group loot,
  quest money (`QUEST_TURNED_IN`), and what you sell at a vendor. A reload or logout pauses the clock and
  the session resumes when you are back within 30 minutes. After a longer or unknown time away (a crash) it
  waits, paused: continue it, or save it as of when you left (an estimated end
  time, and the window says so, when the game did not note that moment).
- A session counts at most 200 kinds of items. At that limit the chat says once, and the window says for as long
  as the session is open, that new kinds are no longer counted and the total may be too low.
- Each item is valued from your own last full scan of this auction house (or a search since) when it is from the
  day of the Everloot market value or later, else from that market value (the file the Everloot Desktop App writes).
  When only one of the two has the item, that one counts; with neither, the vendor price. The window says which. With
  the cut on (the default) 5% is taken from market and scan values, as the faction houses take it.
- While the shared price file is still being checked after a login or reload, a session with items shows no total. The
  window says so and fills in by itself. Stopping then stops the clock at once and saves the session when the check
  ends. It keeps the auction house you stopped at, so walking away, a reload or a logout cannot give it another
  house's prices. A session left waiting by an older version has no house noted: it is saved with vendor prices
  only. Finished sessions keep the values they were saved with.
- Total = item values + looted money + quest money. Vendor sales are shown apart and not added: the items
  sold are already in the item values.
- The window shows the clock, total, gold per hour, the value by source, the top five items and the zone.

Sessions are personal. They live in `EverlootDB.gph`, not in `EverlootDB.records`, so no uploader reads them
and nothing is sent. The last 50 finished sessions are kept in `EverlootDB.gph.sessions`, oldest first, each:

| Field | Meaning |
|---|---|
| `v` | Shape version, 1. |
| `character`, `realm` | The character that ran it (kept in your file only). |
| `startedAt`, `endedAt` | UTC, `YYYY-MM-DDTHH:MM:SSZ`. |
| `seconds` | Time the session ran, pauses left out. |
| `zone`, `zones` | The zone it started in, and every zone entered, in order (at most 10). |
| `money` | `{ loot, quest, vendor }` in copper. |
| `items` | `{ itemId, count, unit, source }` per item, most valuable first. `unit` is copper per item after the cut; `source` is `market`, `scan`, `vendor` or `none`. At most 200 items. |
| `itemValue`, `total`, `perHour` | Copper. `total` is `itemValue` + `money.loot` + `money.quest`. |
| `cut` | The auction cut taken from market and scan values: 0.05, or 0 when off. |
| `byZone` | What the session measured in each zone, by zone name: `{ seconds, loot, quest, items = { [itemId] = count }, total }`, `total` valued with the units in `items`. Empty when the farm helper was off; missing in sessions started before the version that added it. |
| `realmId` | The realm's server id, when the game gave one. Comes with `byZone`. |

The farm helper is a small window with the same session, one button to start or stop it, the farm you picked, and
one of three lists. Open it with the **Farm helper** button on the Gold tab's Session page, or `/everloot gph farm`. The lists: suggested farms, your own ore and herb spots, or your zones. While the open-world module is on, each vein you mine or herb you pick saves the place
you stood at. The same kind of node within 10 yards is the same spot; tin beside copper is two. Spots within 60 yards
of each other form a group, and each spot shows how long ago you last gathered there. It does not say when a node returns: the game does not tell. A group you switch off leaves the list until you
switch it on again. When a session is open on another character, the window names that character.

**Suggested farms** is the list the window opens with, also for a player who has gathered nothing yet: what one ore
or herb sells for on your own auction house, and the zones where it is found. **Mining** lists only ore, **Herbs**
only herbs, and **Show both** brings back the full list.
- The price is for one item after the house cut. It is not gold per hour. It comes from your own scan or search of
  that house or from the price file the Everloot Desktop App brings, whichever is newer; each row says which, how old
  it is and how many were listed. While the price file is still being checked, no price shows and the rows say so. The
  other faction's house is never used.
- The highest price comes first. An item with no known zone waits below those with one, and below that a price that
  is too thin (5 or fewer listed) or too old (more than 2 days), with the reason. With no price at all the window says
  how to get one and still shows the zones.
- "Your spots" in a zone are your own, and **Show** lists them. "Reported by 5 installs" is a zone from
  `modules/gather_zones.lua`: only zones that 3 or more installs agree on, as the site's gathering pages show them,
  with the day of that data. The lowest gathering skill seen there is not a requirement. The file holds no position.
  No zone or price is guessed, so the list is short today: no herb zone has 3 installs yet.
- To bring the zones up to date, save the site's two gathering pages and run
  `python scripts/build-gather-zones.py <mining.html> <herbalism.html>`; it stops when a page does not read as expected.

**Picking a farm**: press **Pick** beside a zone in Suggested farms, then **Start**, in the same window.
- The top of the window names the farm (the zone, and Mining or Herbs). Away from it, it says which zone you are in
  and which to go to, without a direction or distance: the arrow works inside the farm. A cave inside the zone
  counts as the zone.
- A farm is a zone, not a list of spots. When you have no spots there yet, the window says so, and each one is added
  as you gather.
- Start works without a farm, and picking another farm does not change a running session. **Clear** drops the farm.
- The pick is kept in `EverlootDB.farm.picks` (the zone's map id and name, and ore or herb), so it is still there after
  `/reload`. Each character has its own, under the character's key and never its name, and it is never uploaded or
  shared.
- A session measures at most 10 zones. A zone you only crossed, where nothing was earned, makes room for a new one,
  so travel does not use them up. The time you spent there is kept with the open session (`madeRoom` in
  `EverlootDB.gph.current`). When you come back and there is room to measure the zone again, its gold per hour is over
  all of that time. There is no room when all 10 zones already have earnings: the zone is then not measured, and what
  you earn there still counts in the session's total.
- An open session keeps the time of at most 40 such zones. With 40 kept, a zone you enter for the first time is not
  measured for the rest of that session, and its earnings count in the session's total only. A zone whose time is kept
  can still come back, because it changes places with the one that makes room. The kept times are not saved with the
  finished session.
- A zone can be picked only from Suggested farms. No herb zone has 3 installs yet, so today a herb farm can be picked
  only in a zone where you have gathered herbs yourself.

**The arrow**: while a session runs, an arrow on your screen points to your next spot, with its name and the
distance in yards. It starts above your character, below the game's red messages. Drag it to move it: it stays
where you put it, also after `/reload` (`EverlootDB.farm.arrowAt`).
- It uses the spots of the farm you picked: ore for Mining, herbs for Herbs. With no farm picked it uses your ore
  and herb spots in the zone you are in. A group you switched off is left out.
- The next spot is the one that has waited longest for the way there: the seconds since you last gathered at it,
  for each yard you have to go. A spot nearer than 60 yards counts as 60 yards away. One you were at in the last
  two minutes comes after every other one, so the arrow moves on once you have mined a spot. When you come within
  15 yards of a spot and gather nothing, it counts as found empty and the arrow moves on too; the spot's saved time
  does not change. The arrow never points to a spot you are standing at. The order is one function, `A.Order` in
  `modules/farm_arrow.lua`.
- It ranks places you gathered at. It is not a planned route, and it does not know when a node returns.
- The window names the same spot below the session's numbers, with the direction in words: "Next spot: Copper
  Vein, 120 yd north-east, mined 12 min ago".
- No arrow in a dungeon or raid, where the game gives no position, outside the picked farm, and while the session
  is paused or waits. Where the game does not say which way you face, the arrow is left out and the direction
  stands beside the distance in words. Without a world position the distance comes from the zone map and reads
  "about".
- **Arrow: on** in the window turns the arrow alone off and on again. The choice is kept in
  `EverlootDB.farm.arrowOff`.
- While it shows it reads your position and facing ten times a second, and once a second while it has nothing to
  point to. With no session running it reads nothing.
- If the arrow fails it hides and `/everloot status` says why on the `farmarrow` line. It looks again a second
  later and comes back by itself when that works; the session and what the addon records go on meanwhile.

**The marks**: while a session runs, your spots are marked on the world map and on the minimap, ore in amber and
herbs in green.
- They are the spots the arrow may use: those of the farm you picked, of its kind, or with no farm picked your ore
  and herb spots in the zone you are in. A group you switched off is left out.
- The world map marks the spots that are on the map it shows, each where you stood when you gathered. A spot in a
  cave with a map of its own is on that map, not on the zone's. The marks keep their size when you zoom the map.
- The minimap marks the spots within its reach, by their distance and direction from you. They follow its zoom
  and, when you have the minimap turn with you, your facing. A spot outside the minimap is not shown: no mark is
  moved onto its edge. The minimap counts as round. When another addon says through `GetMinimapShape` that it is
  square, or which of its corners are, marks show in the square corners too.
- No marks in a dungeon or raid, where the game gives no position, outside the picked farm, and while the session
  is paused or waits. The minimap shows none where the game gives no world position, and none while it turns
  with you and the game does not say which way you face. Nothing is guessed.
- Four settings on the Helpers settings page: **Farm marks on the world map**, **Farm marks on the minimap**,
  **Farm mark size** (Medium, Large or Small) and **Farm mark opacity** (100%, 75% or 50%). The size and the
  opacity are for both. They apply at once and are kept in `EverlootDB.farm.marks`.
- The marks are plain pictures on two frames of the addon's own that take no mouse, so you click the map and
  the minimap through them. They are not map pins. No new mark is made in combat: the ones there are stay in
  use, and the rest come when combat ends.
- While a session runs they are placed again five times a second. A closed world map or a hidden minimap is not
  read at all, and with no session running nothing runs.
- If the marks fail they hide and `/everloot status` says why on the `farmmarks` line. They try again a second
  later and come back by themselves; the arrow, the session and what the addon records go on meanwhile.

**Your zones** is your own gold per hour in each zone, best first, with the time each number rests on.
- It reads your finished sessions that are known to be from this realm, all your characters together, at the values each session was saved
  with. The same number stands below a zone in Suggested farms when you have measured it, and nothing does when you
  have not.
- A session measures time, items and money in the zone they came from. Pauses count for no zone, and vendor sales are
  left out as they are in the total. Measuring ends at the first item the session no longer counts (over 200 kinds)
  that is picked up while a zone is measured, and an eleventh zone is not measured.
- A session from before this was added counts when it names one zone. One that names several is left out, because its
  gold cannot be split. No saved session or total is changed.
- A zone measured for less than 10 minutes is listed below the others, not ranked.

The spots live in `EverlootDB.farm` (each with the ores or herbs it gave; at most 2,000; the one not visited for the longest time makes room), are
shown on the realm they were found on (by server id; on a login where the game gives none, nothing is shown or
saved and the window says so), and never leave your file. The helper only shows things: it never moves you,
targets, casts or gathers. **Farm helper** on the Helpers settings page switches it off: then it draws nothing, the arrow and the marks included, and
saves no new spots and no time per zone.

The running session is `EverlootDB.gph.current` (item counts in `counts`, by item id); `EverlootDB.gph.cut`
holds the cut setting.

### Lifetime gold

With Gold and Auction scans enabled, opening Blizzard's Auctions tab lets the addon save the latest complete
list of active owned lots for Desktop Chat. The list stays on this computer. It includes the visit's house, item,
quantity, buyout and estimated time left when WoW provides them. The game writes the save at logout or `/reload`.

With the gold switch on, the addon reads fifteen of the Statistics window's Wealth and auction entries for the
character you are logged in with: total gold acquired, looted, from quests, from vendors and from auctions, most gold
ever owned, the largest bid and sale, gold spent on travel, barber shops, postage and talent respecs, auctions posted
and bought, and talent respecs. It reads them at login, after your money changes and at logout, never in combat, and
keeps one `wealth_owned` row per character (the latest read) in your SavedVariables file. A statistic the game does not
give is left out, never written as zero. No other player is read.

`wealth_owned` never goes in an upload. It leaves your computer only through the Everloot Desktop App's private sync,
for a character you linked, and everloot.app keeps it only if you turned that character's gold sync on; its page shows
it only if you also turn on "Show gold". Turning the gold switch off deletes the rows.

## Completion tracker

On in a new install; an older install keeps its choice. `/everloot completion on` (then `/reload`) enables it when off. It reads the game's achievement, reputation, title and quest
chain lists with the calls Forever's own windows use, in chunks across frames, and waits out combat.
`/everloot completion` reads now; `/everloot completion off` deletes every row it wrote. It never tracks,
expands, clicks or changes anything.

Your own achievements, reputation, completed quests, professions, talent build, character sheet stats, PvP standing
and gear are not recorded. Blizzard's character API supplies them to everloot.app
(`docs/design/specs/2026-11-17-blizzard-api-first.md`), and the window's Collection and Home read achievements,
reputation and completed quests from the game as they draw. The first load of this release deletes any rows of those
kinds an older version left in the saved file (`gear_snapshot`, `talent_snapshot`, `achievement_owned`,
`reputation_owned`, `quest_owned`, `profession_owned`, `talent_owned`, `stats_owned`, `pvp_owned`).

- **Catalog rows** (`achievement_catalog`, `reputation_catalog`, `title_catalog`, `quest_chain_catalog`):
  ids, names, criteria text, standing headers and quest ids. No player data. The site lists an entry after 3
  installs report it identically. Completed quests are read only to find the chains they belong to.
- **Titles** (`title_owned`): the titles your character holds, under an 8-digit key made from your install id and the
  character's GUID, never the name. Blizzard's API returns no titles. They leave this file from the upload page, with
  the collection choice ticked and a verified grant, or through the Desktop App's private sync described below.
- **Raid lockouts** (`lockout_owned`, owned.lua): this week's saved instances, under the same key. Blizzard's API
  returns no encounters. They are never part of an upload file. The Everloot Desktop App's private sync sends them
  only for a character you linked, and everloot.app keeps only the categories you switched on. Each read replaces this
  character's rows, and `/everloot completion off` deletes them with the rest. Your boss kills (`boss_kill_owned`,
  boss_kills.lua) sync through the Desktop App for a linked character and are public on character and guild pages
  and rankings. Hidden characters and guilds stay out. Turning completion off deletes local kill rows.
- A changed catalog entry replaces its earlier row. Titles are additions.
- The file stays bounded: at most 1500 achievements read and about 3 MB of completion rows and remembered ids in
  all. A limit reached stops recording, says so once in chat that session, and `/everloot status` says which one.
- Combat (`PLAYER_REGEN_DISABLED` or `InCombatLockdown`) pauses a read between frames; it picks up when
  combat ends. `/everloot completion off` also stops a read that is under way.
- The reputation list is the rows the reputation window shows now; a collapsed header hides its factions
  and the module never expands one. `/everloot status` says how many headers were collapsed.

## Settings

Esc > Options > AddOns > **Everloot**, or `/everloot options`, lists every module with a switch: what it
records and where it goes. A switch that has a `/everloot` command runs that command, so the page and chat
always agree. Changes apply after a reload; the page has a **Reload now** button. A client without the
game's options API shows the page as a window instead.

Five switches on the Tooltips page choose what item tooltips show: **prices** (community market, your scan,
vendor), **vendor price** (what a vendor pays for one unit, in every item tooltip; hold Shift over a stack and
every price in the tooltip reads for the whole stack, the vendor and the auction prices alike, with the header saying
"for N"), **your history** (your sales and purchases from the gold ledger), **sources** (drops, vendors,
reagents, zones) and **disenchant estimate** (observed yields and their estimated value). All five are on for a new
install, are saved in your SavedVariables, record nothing and apply at once, without a reload. **Detail** chooses
Full, Compact (market value and your scan) or Off; with Compact, or at the auction house where the block is kept
short, hold Alt over an item for the full detail, and the header says "Alt for full" when there is more to see.

The disenchant row applies to eligible armor and weapons in Forever's game-file bands, excluding items the files
flag as not disenchantable. Observed yields need three contributing installs. The Desktop App writes them into
EverlootPrices, refreshed daily; reload to read an update. A band the file holds no results for shows a quiet "not enough data yet" line; a file without the block (no Desktop App, or an older one) adds nothing to the tooltip.
The tooltip's first disenchant line sets what disenchanting pays (mean units across all disenchants, at prices for
your current realm and auction house) against what selling the item pays, the better of its auction estimate and
vendor price, both after the 5% house cut on anything sold at auction (a vendor takes no cut), and says which is worth
more when every price is known and current. The line names the buyer, "vs vendor" or "vs auction": a copy that is
bound, or an item this house has no price for, is compared with the vendor. Each material follows with its icon, name,
observed chance, units range and price. Missing prices make the value "at least"; missing, stale or thin prices
prevent a comparison. Compact tooltips keep the first line alone (hold Alt for the rest). Estimates leave out the deposit and do not
promise a sale, profit, eligibility of an individual bound copy, or the character's enchanting skill.

Type `/everloot disenchant` to open **Disenchant Review** for your current bags. It ranks gear with complete,
current estimates by gain per item and shows expected materials when you select a row. Bound items, and items this
house has no price for, compare with vendor value. Rows with uncertain prices or binding are listed without a ranked gain. This review reads the bags
without saving inventory or using items.

Type `/everloot crates` (**Settings > Actions > Open crates**) to see what the Waylaid Crates in your bags cost to
fill. Each material bundle is read live from the crate's own text; the addon has no crate list. For every bundle the
page shows the count, how many are in your bags, how many are missing, the price of one, and the cost of the full
bundle and of the missing part at this house. It marks the cheapest bundle, and says so when a different one costs
least to finish from your bags. A material gets a price only when its name belongs to exactly one item Everloot can
name; the two items named Dark Iron Ore stay without one. Missing and old prices, unreadable lines and texts that are
still loading say so. Merchant's Favor and coin show as unknown, because the client does not report them for a crate.
English client only for now. Craftsman's Writs are not included: the quest log does not say that a quest is a writ or
which item it wants. The page saves nothing and never uses a crate.

When a character on this install has disenchanted the item before, a last line says what those disenchants gave.
Disenchant with Everloot's open-world collection on to start. The last 500 entries per character stay only in
`EverlootDB.disenchantLog`, outside uploaded records; when the local ledger knows a purchase, the entry also saves
that item's average paid per unit on this realm at capture time.

### Choosing features

A few seconds after the first loading screen, every install (new or updated) is asked once which parts of Everloot
to use, before the player-names question. `/everloot setup` asks again at any time. There are three answers:

- **Everything** turns on the item tooltip lines, the auction house tab and its first-visit introduction, the Everloot window
  and minimap button, and the character switches in Data Sharing (gold, characters, guild).
- **Collect data only** keeps World, Recipes and trainers, Zone map corners and Auction scans on, so the Everloot
  tab at the auction house still sends the scans you start. It turns off the tooltip lines, the first-visit introduction, the
  window, the minimap button and its button drawer, the merchant and mailbox helpers and the character
  switches. For players who keep Auctionator or other addons for those jobs.
- **Choose myself** changes nothing and opens the settings.

No answer changes the census, player names, the installed addon list, the completion tracker or local inventory snapshots. Those keep their
own switches, since turning them off deletes their rows. Tooltip lines change at once; the rest changes after a
reload, which the window offers. It also says where the Desktop App is (everloot.app/addon), which uploads after
logout or `/reload`, and that player names are on in a new install, with `/everloot players off` to turn them off
and everloot.app/players/opt-out to hide a character.

## The Everloot window

Left-click the minimap button, or `/everloot window`, for the Everloot window. Its sidebar has Home, Characters, Guilds,
Gold, Collection, Attunements, Professions and Settings. Drag the grip in its bottom-right corner, which sits in its own strip under the pages, to make the whole window bigger or smaller (from three quarters to one and a half times,
never larger than the screen); right-click the grip for the normal size. The size is kept for the next session.

- **Home** lists every character this install has seen: level, gold to the copper ("-" for none), professions, raid
  lockouts (a column shown only while some character has one) and when it was last seen ("today", "3d ago", then a
  short date), grouped by realm under its short name ("Realm 4 PvP"), with each realm's total when there is more than
  one realm and the account's total.
  Above it, this character's gold, a "This week" line (gold in and out over seven days) and the account's week when it
  differs, and the gold per hour session with its button. Beside it, what this character is missing (achievements,
  factions, titles, recipes, raids), each count a click from its page; a count of 0 is left out.
- **Gold** has four tabs. **Overview** shows the period's gold earned, spent and profit, every character's gold by realm
  (each realm under its short name, "Realm 4 PvP"), and a chart of gold earned (up) and spent (down) for each day of the period, or each UTC hour for Today; hover a
  day for its earned, spent, net and the gold held at its close. **Ledger** lists the money events by category, by
  day or by receipt. **Sales** lists auction sales one by one or by item. **Session** is the gold per hour session, with a
  button that opens the farm helper.
  Hover a paid sale to see earlier purchases of items with that name by the same character.
  Overview, Ledger and Sales can be set to today, 7 days, 30 days or all, and to this character or the account;
  Session has neither.
- **Characters** shows the characters seen on this install. Select one to see their last XP and rested XP,
  zone, hearthstone, equipped item level, gold and professions. Website dungeon clears appear when
  Everloot Desktop has a current public summary for that exact character and realm.
- **Attunements** opens on a chooser: one card per tracked chain with what it unlocks, your progress and whether this
  character can start it now (level, class, faction or a quest that comes first). Click a card to see the chain as a
  graph of its steps, done ones ticked and the next one lit; click a step for where it is, what to do, its level and
  what comes before it, with Set waypoint and Open map when the client maps the zone. Onyxia's Lair for your faction's
  route with the Drakefire Amulet's bag state, Wailing Caverns before, inside and after the run, and the class chains
  (Felsteed, Dreadsteed, Charger, Rhok'delar, Benediction, Mage's Wand) with every step's giver, zone and
  coordinates from the Classic quest data; announced raids show the opening date and any gaps in requirement
  coverage. Live reads only, no upload or saved progress.
- **Collection** opens on an overview: one row per area (achievements, reputation, titles, quests, dungeons and raids,
  mounts, pets, toys and flight paths) with how much of it is done and a bar, and the overall count at the top; click a
  row to open that area. Achievements, reputation, titles, raid lockouts and quest chains come from the rows the
  completion tracker wrote, so they need `/everloot completion on`; with it off the tab says so and has a button that
  runs that command. Quests can be browsed by zone and giver or by chain. Desktop supplies player-confirmed
  website quests. Offers seen at local NPCs and quest progress stay on this install. The browser counts
  the quests it can track. It shows this character, or the account: every character in the roster, each item done when any
  of them has it, with the name of the character that does. Inside an area the list is grouped under headings that
  open and close with a click (achievements by category, reputation by the reputation window's headers, quest chains,
  mounts and pets by their journal source, flight paths by continent), each with how many of the items under it are
  done ("3 / 8 (37%)"), an icon on each row, a green check for done and a red cross for missing, and the game's tooltip
  on hover. **Missing only** hides what is done at every level. The mouse wheel scrolls the list; the bar beside it
  shows where you are. Achievement points show only when they are not zero.
  - **Dungeons & raids** lists the instances players agreed on, their bosses with your kills and this week's
    lockouts. A boss opens on its drops: the public drop rates (three installs) the Desktop App wrote into the price
    file, from the creatures this install saw in that fight or, failing that, from the NPCs the file names as the
    boss is named (the boss's tooltip says which). Each drop shows its rate and loot windows; a drop that is a mount,
    battle pet, toy or appearance is marked with whether this character has it, read from the game. Without the
    price file's drops block the bosses stay plain rows and the summary says why.
  - **Mounts** lists every mount the game lists for this character (the other faction's only once collected), with
    its source. **Pets** (one row per species) and **Toys** list what the Pet Journal and the Toy Box list under their
    own filters; clear those filters in the Collections window to see everything. These three are read from the game
    and never recorded.
  - **Flight paths** lists the game's flight-map nodes for your faction and neutral ones, by continent, marked found
    or not yet found, read from the game and never recorded.
- **Professions** shows each profession in the profession book with its rank, the recipes recorded for it by
  difficulty colour (each count in the game's colour) and one trainer line: the first recipe a trainer you visited
  teaches at your rank ("At your rank", since whether you already trained it is not recorded) or the next rank's.
  The **Cooldown tracker** line above the cards shows or hides the cooldown panel under the minimap (so does
  `/everloot tracker`); the button says which it will do. The panel lists each character's recipe cooldowns with a
  countdown and Ready, and Dedicated Study, the Legacy perk that raises your lowest tradeskill once a day (a 23-hour
  cooldown in the client files), for each character who has it.
  **Ranks and trainers**, a button at its bottom, lists per profession the recipes trainers you visited teach from
  your rank up, lowest rank first, with the cost and the trainer and zone. **Crafting costs**, the other button, lists the recipes this install recorded under this
  character's profession names (recipe rows carry no character, so an alt's recipes in the same profession show too)
  with what their reagents cost at the price file's market value (a vendor's price instead when a vendor you visited
  sells the reagent for less), what one product item sells for and an estimated profit, sorted by that estimate or by
  name; profit per craft is green for a gain and red for a loss. One short line says which auction house's prices and
  how old the price file is. Choose a recipe and a craft count to see each reagent's unit price and subtotal, the output
  per craft, the materials cost per item, and estimated sales minus the auction-house cut and materials. Reopen your
  in-game profession window to read the output of previously recorded recipes; until then the recipe has a cost but
  no sale or profit. A missing or ambiguous reagent price leaves the material total and profit unknown.
  **Route: buy all / Route: cheapest** shows the make-and-buy list for the count (see Crafting profit and recipe plans).
  Use Up and Down past five reagents. Gold also has a **Crafting costs** shortcut to this screen.
  **Add to shopping list** adds those reagents to your active shopping list (see
  Shopping lists). Your bags and bank are not read.
- **Settings** opens this page. "What you've added", the row counts in your saved file, is on that page now.

Ask, Build plan and Auctions are no longer in the sidebar. `/ask` and `/everloot plan` (the planner workspace) still work.

The Gold tab and the character list on Home read two tables that exist only in your SavedVariables file.
`EverlootDB.roster` holds one row per character you log in with (name, realm, class, level, faction, gold while the
gold module is on, professions); the **Your characters** row in the options turns it off. A character seen while
Forever leaves the realm name blank keeps its realm: the server id in its GUID is the identity, the name is remembered
per server from a login that had it, and gold snapshots and money events keep flowing on it. A purse that reads zero
at logout or right after login does not overwrite the gold stored for a character. `EverlootDB.ledger` holds
your money events, your auction sales and each character's closing gold for each day, kept per character: up to 5,000
events and 90 days, 2,000 sales and 400 daily closes, the oldest dropped first. For days before the ledger existed, the
Gold tab also reads the older `money_event` rows from the file, without copying them. Neither table is a record, neither is
read by an upload, and nothing in the window uploads anything. An auction sale is recorded when you collect its
letter at the mailbox, from the invoice: item name, count, the price after the auction house's cut and the deposit.
The buyer's name is never read.

When the game says a buyer was found, Sales lists the item at once as "gold pending". Collecting the letter
turns that row "paid" with the price; a row with no letter after 48 hours reads "unmatched", and a letter collected
later still fills it. The ledger also records repairs and vendor purchases at an open merchant (a repair paid from the
guild bank costs you nothing and is left out), gold traded with another player (Trades in, Trades out), gold sent with
a letter (Mail out) and gold in a letter from one of your own characters (Mail in). A letter from anyone else, or the
auction house's own letter, adds no Mail in row. Gold that goes from one of your characters to another is marked as
such: with the account selected it leaves the totals and shows on its own line, "Moved between your characters";
with one character selected it counts as that character's gold in or out. The trade partner's and the letter's names
are compared with your own characters' names and then dropped. These categories are local only and never uploaded.
Today, 7 days and 30 days start at UTC midnight (today, today and the 6 days before it, today and the 29 days before
it).

The window is built the first time it opens and registers no events, so recording never depends on it. An error
inside it closes it until `/reload` and `/everloot status` names the error. The **Everloot window** switch on the
settings page turns it off; the minimap button then opens the plan workspace as before. The crest it uses is
`media/crest.tga`, which the release zip carries beside the code.

The minimap button sits on the minimap's edge like other addons' buttons, at the top-left at first; drag it around the edge to move it, and it stays there. Hovering it shows what its clicks do. The Minimap button switch on the settings page hides it after a `/reload`; `/everloot window` still opens the window.

The minimap button also holds other addons' minimap buttons. Buttons made with LibDBIcon (most addons' round
minimap buttons) move into it at login when the drawer is enabled. It starts off for new installs; existing
players keep their saved setting, and upgrades without a saved toggle keep it on. Use `/everloot buttons on`
to enable it. Hover the button and they show in a small panel beside it, on the side away from the map, which closes
when the mouse leaves. Its clicks stay the same. Blizzard's own minimap buttons and any other button are left
where they are. The first time it gathers a button, chat says how many. `/everloot buttons off`, or the **Addon
buttons in the Everloot button** switch on the settings page, turns it off; the buttons go back around the
minimap after a `/reload`.

## Census

On in a new install, which says so once in chat; an install from before the census keeps it off until
`/everloot census on` (then `/reload`). It counts who plays what: race, class, level and faction,
never a name. It leaves your computer from the upload page, or from the Desktop App if you allowed the
census there. `/everloot census` says whether it is on and how many rows it holds; `/everloot census off`
stops it at once and deletes every row it wrote.

- **Your own characters** (`census_self`): at login and at each level-up, your character's game id
  (GUID), race and class tokens (`UnitRace` and `UnitClass` second return, e.g. `Scourge`, `HUNTER`),
  level, faction and realm.
- **Players you see** (`census_seen`): the same fields, without the realm, for players near you: ones you
  target, mouse over or group with, and ones the game shows a nameplate for (`NAME_PLATE_UNIT_ADDED`; your
  own nameplate settings decide which players get one). Each row says how you first saw the player that day
  (`target`, `mouseover`, `group` or `nameplate`). Units
  with a hidden level, no race, class or faction, or a GUID that is not a player's are skipped, and so
  are you.
- Nothing else is read about another player: no name, guild, gear or position.
  `addon/tests/census_contract.py` fails if `census.lua` names a call that could read them, and lists
  every call the module may make.
- One row per character per UTC day, with the latest level that day. At most 2,000 rows of each kind;
  the oldest days go first. A player already recorded today at the same level costs no new memory, so
  mouseover and nameplates in a busy city stay cheap. New players are read from nameplates at most 10 a
  second; the rest are read when their nameplate shows again.
- The rows are sent from the upload page, which counts them first ("312 characters seen, 2 of your
  own"), or by the Desktop App if you allowed the census on its setup screen or in its settings. The
  command-line uploader never sends them. The server replaces each GUID with a keyed hash before it
  stores anything, and the site publishes only counts that cover at least 10 characters from at least
  3 installs (`docs/design/specs/2026-10-18-census-design.md`).

## Players

On in a new install; an install from before 17 November 2026 keeps its choice, off unless the player turned it on
(`docs/design/specs/2026-11-17-blizzard-api-first.md`). The names feed the armory's discovery of characters on
Blizzard's API (`docs/design/specs/2026-10-20-player-pages-design.md` for the player pages). This is the one module
that reads other players' names and guilds, so it is separate from the census, which never does. A new install says
once in chat, and in the feature chooser, what it records and how to turn it off. `/everloot players` says
whether it is on and how many characters it holds; `/everloot players off` stops it at once and deletes every row.
An install from before with it off is asked once, in an Everloot window a few seconds after the first loading screen
and never in combat: **Turn on** runs `/everloot players on`, **Leave off** keeps it off. A new install, already on,
is never asked. The window says what is recorded and points to `/everloot players off` and the hide form
(everloot.app/players/opt-out). Either answer, or `/everloot players on|off` typed or set on the settings page, is
saved as `playersAsked`, and the question never comes back. `addon/tests/options_contract.py` holds the rules.

- **What a row holds** (`player_seen`): name (`UnitName`), realm (`GetRealmName`), race and class tokens
  (`UnitRace`, `UnitClass`), level (`UnitLevel`) and the guild name when the game shows one (`GetGuildInfo`).
  The date is the row's `capturedAt`; the site keeps the day, not the time.
- **A second row** (`guild_kill`): when `ENCOUNTER_END` reports a kill inside a dungeon or raid and the game
  shows your character in a guild, the guild name, realm, your faction (`UnitFactionGroup`), the encounter, the
  instance map id and difficulty (`GetInstanceInfo`) and the time. No character name. At most 60 a UTC day; written
  only while the module is on, and `/everloot players off` deletes these rows with the others. The guild page
  counts a kill once two installs report it.
- **Whom it reads**: your own characters at login and at each level-up, and players you target, mouse over or
  group with (`PLAYER_TARGET_CHANGED`, `UPDATE_MOUSEOVER_UNIT`, `GROUP_ROSTER_UPDATE`). Not nameplates, not the
  guild roster, not the who list, not inspection. Players from another realm are skipped.
- **Nothing else**: no position, gear, GUID, chat or history. `addon/tests/players_contract.py` fails if
  `players.lua` names a call that could read them, and lists every call the module may make.
- **Load**: a player already read is left alone for 10 minutes, target and mouseover reads are at least a
  quarter of a second apart, at most 300 new characters a UTC day, at most 1,000 rows in the file (the oldest
  go first, about 200 KB). One row per character, kept in place.
- **Sending**: from the upload page, which counts the rows first, and from the Desktop App while its "Send the player
  pages with the uploads" setting is on (on in a new Desktop App install). The command-line uploader never sends them.
  The site drops them until the owner has turned the player pages on.

## Dungeon progress

Open Collection → Dungeons & raids to see your tracked dungeon clears and expand the boss checklist. A clear counts
when you have recorded a kill for every boss on that dungeon's tracked checklist. The Armory uses the same checklist.

With Everloot Desktop, public progress for a matched player on your realm can appear as a slim green bar on the game's
player tooltip. Desktop refreshes the file in the background. The addon reads the new data after a UI reload once
Everloot Progress is installed and loaded. A tooltip appears only while its data is current.

## Boss pulls

Not in any build until `E.RUN_RECORDS` is on (`docs/RELEASING.md`, "Release gates"). Then it is on by default, new
install or upgraded, and says so once in chat. After each boss pull in a dungeon or raid it writes one `pull_summary`
row: the boss, kill or wipe, how long it took, and for each member of your group their name, class, role and the
damage done, healing done, damage taken and deaths that the game's own damage meter (`C_DamageMeter`) shows.
`/everloot pulls` says whether it is on and how many pulls it holds; `/everloot pulls off` stops it at once and deletes
every row.

- **No combat log.** Forever restricts `COMBAT_LOG_EVENT_UNFILTERED`, and the module never registers it. It reads the
  meter's totals once per pull, after combat ends, when the client stops hiding them. A total the client still hides,
  or a member with no meter line, is left out of the row, never written as zero. A client without the meter gets rows
  with the group and assigned roles only, and `/everloot status` says so.
- **Role**: the group role the game shows (`UnitGroupRolesAssigned`), marked `assigned`; without one, healer when
  healing done was larger than damage done, else damage, marked `inferred`. A tank is never inferred.
- **Nothing else** about another player: no gear, talents, guild, position or chat. `addon/tests/pulls_contract.py`
  lists every call the module may make.
- **Size**: about 150 bytes a member. At most 200 pulls and 2,000 member entries in the file (about 300 KB); then it
  pauses like every other kind.
- **Matching**: a meter line goes to a member by `isLocalPlayer`, then GUID. A line whose GUID is readable but not in
  the group (a pet, a creature, a stranger) is ignored; the name is used only when the GUID is hidden and the class
  agrees, and two lines for one member leave that total out.
- **Sending**: from the upload page, which counts the rows first, or the Desktop App; the command-line uploader never
  sends them. The site keeps them privately for a year in their own tables, shows them nowhere, and deletes any
  character someone hides on the site's hide form. None of this has run in the Forever client yet.

## Linking a character

`/everloot link <code>` links the character you are playing to your everloot.app account. The site shows the
code (`EL-7K3Q-9P`) to a signed-in player; it works once, for 15 minutes. Nothing happens without the command.

- **What a row holds** (`character_link`): the code, your character's name, realm, race, class, level, faction
  and GUID, and the completion key for it. Only your own character is read.
- **Sending**: after `/reload` or logout, the Everloot Desktop App, signed in with permission to link
  characters, sends the row to your account's link endpoint and nowhere else. Uploads never carry it. The site
  keeps a keyed hash in place of the GUID.
- **What a link is**: a claim made from this file, not proof that you own the character. If another account
  links the same character, both links are frozen.
- A new code on the same character replaces its row; at most 10 rows are kept. `/everloot link` says how many
  there are and `/everloot link clear` deletes them.
  `addon/tests/link_contract.py` lists every call the command may make.

## Talents, selftest and the plan panel

### Bring a website plan into the game

Open `/everloot` for the **Talents / Raid** workspace, or load a plan straight into the plan panel with
`/everloot plan <share code>`.
Right-click the minimap button, or use `/everloot options`, for collection settings.
`/everloot status` still prints the collector status.

1. Make a build on everloot.app's talent calculator or raid planner and choose **Copy for addon**.
2. Open the matching tab in the addon, paste the link or code, and click **Import** (or press Enter).
3. Talents shows your progress, and the next point when the plan carries a spend order (see
   [Spend order](#spend-order)). Raid compares class counts per group and checks buffs on the current
   roster. Apply points and arrange players yourself.

Talent export copies the selected set only. Talent links with two sets import the first; a second-set-only
link imports that set. A link carries each set's spend order beside its code, `#plan=<code>&order=<order>`
for the first set and `#plan2=<code>&order2=<order>` for the second, and the set that loads takes its own
order only. Paste links into this Import box: `/everloot plan` takes a bare share code, not a link. For
saved short links, open the website and use **Copy for addon** to choose the set.
Raid codes preserve planned talent trees for the website. The addon cannot verify another player's talent
choices or identify players from a class-only code.
Differences in game build remain visible. Imports stay in your local SavedVariables file; roster names
are never saved by this workspace. **Copy plan link** returns the loaded set to the website under the same
keys, with the order it came with when the addon could read it; an order it could not read is left out,
never made up. **Copy current raid** opens your actual roster there. Use Ctrl+C in the selected field.

The window is created when opened, refreshes on relevant character/group changes while visible, and
uses no polling loop. Escape closes it. This workspace still needs a live-client layout and behavior
check; a passing Lua contract is not an in-game test.
Drag its header beside the game's talent window to keep the next-point highlights visible.

- **Talents** (read live, never recorded). Reads your build through `C_Traits` and `C_ClassTalents` when a
  command or the plan panel needs it: the active spec group and, once dual spec is unlocked at level 40, the second
  one, with every spent node, its ranks and choice, and Blizzard's own loadout string from
  `C_Traits.GenerateImportString` when the client returns one (`exportStatus` says `ok`, `unavailable`, `failed`,
  `empty` or `unexpected`). No `talent_snapshot` row is written: Blizzard's API supplies talents to the site.
  `/everloot talents` prints each group and a share code.
- **Selftest.** `/everloot selftest` checks each talent API, that it returns sane data, and that the
  loadout export and import functions exist (`ImportLoadout` and `ViewLoadout` are never called). It
  prints `PASS`, `FAIL`, `SKIP` and `INFO` lines and saves them under `selftest` in the SavedVariables file.
  Run it once with the talent window closed and once open. It also prints your race token (`INFO player
  race`), the value the census stores.
- **Plan panel (display only).** `/everloot plan <share code>` loads an Everloot talent plan and shows,
  beside the talent window, where your build differs and, for a plan with a spend order, the next point to
  spend. A pasted code has no order; a link brings its own through the workspace's Import box.
  `/everloot plan` reopens it (it also has a paste box), `plan hide` closes it, `plan clear` forgets it.
  When the talent window is open it also puts a green overlay on the next talent, when there is one, and
  red ones on mismatches. It never spends a point, clicks, imports a loadout or acts for you. The plan and
  its order are kept in your SavedVariables file.
- **Saved builds.** When the Desktop App has synced your everloot.app builds into the `EverlootBuilds`
  slot addon, `/everloot plan` also lists them in chat, this character's first (the label's name, and its realm when it has one), then the rest of your class,
  and `/everloot plan <number>` loads one (`/everloot plan <number> 2` loads its second talent set, marked `[2 sets]` in the list).
  Each set keeps its own planned or provisional spend order when available; its code, validated order and set
  are kept in SavedVariables and in Copy plan link. Missing or unusable metadata leaves ranks readable with
  unknown order. Older version 1 slot files still load. Addon 0.3.12 ignores the new order fields and keeps
  ranks only; update the addon to follow spend order. Nothing is uploaded by selecting a build.

### Share code, version 1

One line of text, safe to paste into chat or a URL fragment. The web calculator and the addon use the
same format (see `docs/2026-10-17-talent-share-code.md`):

    EL1-<class>-<spec>-<build>-<payload>

| Field | Meaning |
|---|---|
| `EL1` | Format version 1. A reader refuses a version it does not know. |
| `class` | Lowercase class token, as `UnitClass` gives it, e.g. `mage`. |
| `spec` | The client's spec id for the class (Forever has one per class; the builders study reads 1482 and 1484 to 1491 from Blizzard's files, pending `/everloot selftest`), or `0` when unknown. A plan with a spec id that differs from yours loads with a warning. |
| `build` | Client build the plan was made on, e.g. `1.60.1.70450`. A different build shows a warning because node ids can move. |
| `payload` | base64url (RFC 4648 section 5, no `=` padding) of the ASCII text `node:rank,node:rank:choice,...`. |

`node` is the client's trait node id, `rank` is the target rank (1 to 50), and an optional third number is
the zero-based entry of a choice node. A node absent from the list is planned at zero. The site lists the
items by node id, and their order is not a spend order. Example:
`EL1-mage-1482-1.60.1.70450-OTAwMDE6Miw5MDAwMjoxOjEsOTAwMDQ6Mg` carries `90001:2,90002:1:1,90004:2`.

### Spend order

A plan can carry the order its points are spent in, as a token of its own beside the code:
`O1p-<sequence>` when a player planned it, `O1g-<sequence>` when a tool generated it. The format, its
64-point limit and its test vectors are in `docs/2026-10-17-talent-share-code.md` under "Spend order".
For the example code above, `O1p-AABCC` is both points in 90001, then 90002, then 90004 twice.

- With an order, Talents names the next point: the first point in the order you have not spent, even
  when the game says it cannot be bought yet. A generated order is labelled provisional, which is neither
  a recommendation nor a record of anyone's play. The addon does not check that each point could be spent
  at its place in the order; the game says whether the next one can be bought now.
- Without one, the order is unknown and no point is named next. Talents lists the missing points the
  game says you can add now, none of them first, and apart from them any the game says nothing about.
  Item order and node ids are never used as an order.
- An order the addon cannot read (damaged, made by a newer version, of a kind it does not know, over 64
  points, or not matching the code's points) leaves the talents loaded, and Talents says why the order is
  unknown. An order that names a talent your tree does not have is not followed either.
- Addon 0.3.12 loads the talents from these links but not their order: it stops at `&`, and still names
  a next point from the code's item order.

## Test it

The contract tests run the Lua in real Lua 5.1 through `lupa`:

    python -m pip install lupa==2.6 jsonschema==4.25.1
    python addon/tests/run_all.py

`run_all.py` holds the one list of tests that pull-request checks, releases and nightlies all run, and fails
if a test script in `addon/tests/` is missing from it. Run one test on its own with
`python addon/tests/<name>.py`. The two planner tests, `raid_plan_contract.py` and `planner_contract.py`, run as their
own CI step.

Run them from the repository root. CI also rebuilds the zip. For a version that is not released yet it
fails if the zip differs from the one committed in `web/public/downloads/`, so commit the rebuilt zip
with the change. For a version that is already tagged, the published zip stays as it is and the next
release builds a new one.

## Where things live

```
addon/
├── Everloot.toc        Interface 16001 (Forever 1.60.1), SavedVariables: EverlootDB
├── core.lua            event dispatch, module registry, toggles, rolling store, /everloot
├── modules/
│   ├── openworld.lua   target/mouseover sightings, NPC window places, loot windows, merchant windows
│   ├── itemfacts.lua   armor, stats and resistances from the item tooltips you see, once per item and build
│   ├── guild.lua       roster, attendance, saved lockouts (published only through an officer)
│   ├── roster.lua      your own characters for the window's Home: name, realm, class, level, gold, professions; local only
│   ├── ledger.lua      the gold ledger's local store for the window's Gold tab; never uploaded
│   ├── auctions.lua    full auction-house scans you start (Forever); listed buyouts on older clients; on in a new install
│   ├── gold.lua        your own gold: loot, quests, vendors, flights, mailed auction sales, postage, buyouts
│   ├── crafting_plan.lua  recipes each of your characters has learned, buy-or-make routes and recipe plans; local only
│   ├── recipe_cooldown_data.lua  recipe cooldowns from the 1.60.1.71139 game files; generated, unconfirmed
│   ├── crafting_history.lua  listing depth and 7-day medians from your own full scans, for learned recipes; local only
│   ├── professions.lua recipe colours at your rank (C_TradeSkillUI); required rank and cost from trainer windows
│   ├── ask.lua         /ask stores a question; the Everloot Desktop App's answers show after /reload
│   ├── link.lua        /everloot link: ties the character you play to your everloot.app account
│   ├── options.lua     the settings page (Esc > Options > AddOns > Everloot, or /everloot options)
│   ├── minimap.lua     the minimap button: left-click the window, right-click the settings
│   ├── drawer.lua      the button drawer: other addons' minimap buttons gathered into the Everloot button
│   ├── shopping.lua    shopping lists saved in your file: items, wanted counts, max prices; one item or a whole list searched at a time
│   ├── deallists.lua   the Deals page's Vendor list, read a few items per frame from your scan
│   ├── auctiontab.lua  the Everloot tab at the auction house: scan, cooldown, Share now, price lookup, shopping lists
│   ├── addons.lua      your installed addons' names, titles and versions; off until enabled
│   ├── mapbounds.lua   each zone's corners in world coordinates, once per zone per build
│   ├── talents.lua     your talent build per spec group, read live, plus the game's own loadout string
│   ├── completion.lua  achievements, reputation, titles, quest chains: catalogs and your titles; on in a new install, older installs keep their choice
│   ├── owned.lua       this character's raid lockouts; runs with the completion tracker
│   ├── census.lua      race, class, level and faction of your characters and players you see; on in a new install
│   ├── players.lua     name, realm, race, class, level and guild of your characters and players you see; on in a new install
│   ├── pulls.lua       each boss pull: your group's names, classes, roles and damage meter totals; on once released
│   ├── selftest.lua    /everloot selftest and /everloot talents
│   ├── plan.lua        share code reader and the display-only plan panel
│   ├── planner.lua     the planner workspace: website talent and raid plans beside your character; /everloot planner
│   ├── raid_data.lua   raid buff list generated from web/src/data/game-data/raid-*.json
│   ├── raid.lua        /everloot raid: buffs missing per group, and a raid share code; display only
│   ├── prices.lua      item tooltips: your latest scan, the Everloot Desktop App's community prices and your sale history
│   ├── drops.lua       item tooltips: where an item drops, from the public rates in the same file
│   ├── gph.lua         gold per hour sessions, kept in your file only
│   ├── gather_zones.lua  zones where 3 or more installs found ore or herbs (generated; no positions)
│   ├── farm_suggest.lua  suggested farms: what ore and herbs sell for on your house, and their zones
│   ├── farm.lua        the farm helper window and your own ore and herb spots, kept in your file only
│   ├── farm_arrow.lua  the arrow to your next spot while a session runs
│   ├── farm_marks.lua  the marks for your spots on the world map and the minimap while a session runs
│   ├── conveniences.lua  sell greys and repair at a merchant, Collect all at the mailbox; each off until enabled, no records
│   ├── window.lua      the Everloot window: Home from what the file holds; built on first open, no records
│   ├── crafting_sources.lua  optional Auctionator or TSM quotes in memory only; source choice and fallback are saved
│   ├── crafting.lua    shared recipe valuation and price sources for native and Everloot profession views
│   ├── view_gold.lua   the window's Gold tab: gold by realm, the ledger, auction sales, the gph session; display only
│   ├── view_collection.lua  the window's Collection tab: achievements, reputation, titles, lockouts, quest chains; display only
│   ├── view_professions.lua  the window's Professions tab: each profession, its rank and recorded recipes, crafting costs; display only
│   ├── native_crafting.lua  recipe estimates, Details, shopping-list controls and trainer hovers
│   └── native_recipes.lua  the profession window's recipe rows: profit tags and a docked Everloot profit list; display only
├── media/crest.tga     the crest, 128 px, packaged beside the code
└── tests/              Lua 5.1 contract tests and their fixtures
```

Every Blizzard call is guarded, so a system missing from the client disables its module instead
of raising an error.
