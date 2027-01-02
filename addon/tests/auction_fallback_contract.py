"""Bounded modern auction fallback; run with uv run --with lupa --with jsonschema python addon/tests/auction_fallback_contract.py."""
from pathlib import Path
from lupa.lua51 import LuaRuntime

ROOT = Path(__file__).parents[1]


def runtime(replicate="nil", saved=""):
    lua = LuaRuntime()
    lua.execute('''
now=1000000; clock=0; timers={}; calls={}; printed={}
time=function() return now+clock end
GetTime=function() return clock end
date=function() return '2026-10-31T00:00:00Z' end
print=function(s) printed[#printed+1]=s end
SlashCmdList={}; GetRealmName=function() return 'Forever' end
CreateFrame=function() return {
 RegisterEvent=function() end, SetScript=function(self,_,f) self.onEvent=f end,
 HookScript=function(self,_,f) self.hooks=self.hooks or {}; table.insert(self.hooks,f) end
} end
C_Timer={After=function(delay,f) timers[#timers+1]={at=clock+delay,f=f} end}
function tick(seconds)
 local ending=clock+seconds
 while true do
  local index,at=nil,ending+1
  for i,t in ipairs(timers) do if t.at<at then index,at=i,t.at end end
  if not index or at>ending then break end
  clock=at; table.remove(timers,index).f()
 end
 clock=ending
end
function fire(event,arg) for _,f in ipairs(Everloot.frame.hooks or {}) do f(nil,event,arg) end end
function call(name) calls[#calls+1]={name=name,at=clock} end
function countCalls(name) local n=0; for _,c in ipairs(calls) do if c.name==name then n=n+1 end end; return n end
key={itemID=2589,itemLevel=0,itemSuffix=0,battlePetSpeciesID=0}
other={itemID=765,itemLevel=0,itemSuffix=0,battlePetSpeciesID=0}
browse={{itemKey=key,minPrice=1,totalQuantity=999999},{itemKey=other}}
itemRows={{itemKey=key,auctionID=1,quantity=20,buyoutAmount=2000},
 {itemKey=key,auctionID=2,quantity=10,buyoutAmount=1500}}
commodityRows={{itemID=765,auctionID=3,quantity=3,unitPrice=33}}
ready=true; browseFull=true; itemFull=true; commodityFull=true
C_AuctionHouse={
 IsThrottledMessageSystemReady=function() return ready end,
 SendBrowseQuery=function(q) assert(q.searchString==''); call('browse') end,
 GetBrowseResults=function() return browse end,
 HasFullBrowseResults=function() return browseFull end,
 RequestMoreBrowseResults=function() call('moreBrowse') end,
 GetItemKeyInfo=function(k) return {isCommodity=k.itemID==765} end,
 SendSearchQuery=function(k,sorts,separate) assert(separate==false); call('search'..k.itemID) end,
 HasFullItemSearchResults=function() return itemFull end,
 RequestMoreItemSearchResults=function() call('moreItem') end,
 GetNumItemSearchResults=function() return #itemRows end,
 GetItemSearchResultInfo=function(_,i) return itemRows[i] end,
 HasFullCommoditySearchResults=function() return commodityFull end,
 RequestMoreCommoditySearchResults=function() call('moreCommodity') end,
 GetNumCommoditySearchResults=function() return #commodityRows end,
 GetCommoditySearchResultInfo=function(_,i) return commodityRows[i] end,
 GetNumReplicateItems=function() error('late replicate must not read') end,
}
for _,name in ipairs({'PlaceBid','PostItem','PostCommodity','StartCommoditiesPurchase','ConfirmCommoditiesPurchase','CancelAuction'}) do
 C_AuctionHouse[name]=function() error('trade mutation '..name) end
end
''')
    lua.execute("C_AuctionHouse.ReplicateItems=" + replicate)
    lua.execute(saved)
    for file in ["core.lua", "modules/auctions.lua"]:
        lua.execute((ROOT / file).read_text(encoding="utf-8"))
    lua.execute("Everloot.frame.onEvent(nil,'ADDON_LOADED','Everloot'); fire('AUCTION_HOUSE_SHOW')")
    return lua


lua = runtime()
lua.execute('''
assert(countCalls('browse')==0,'opening the house never queries')
Everloot:StartScan(); tick(1)
assert(countCalls('browse')==1,'missing ReplicateItems starts the clicked fallback')
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
assert(countCalls('search2589')==1,'browse keys select a search, not browse prices')
fire('ITEM_SEARCH_RESULTS_UPDATED',other)
assert(not EverlootDB.records.auction_scan,'mismatched events ignored')
fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
assert(not Everloot:Scanning())
local rows=EverlootDB.records.auction_scan
assert(#rows==3 and rows[1].copper==100 and rows[1].count==20)
assert(rows[2].copper==150 and rows[2].count==10)
assert(rows[3].copper==33 and rows[3].count==3)
assert(not EverlootDB.records.auction_snapshot,'partial observations never claim full snapshot')
assert(not EverlootDB.lastScans,'partial observations never replace the own full scan')
assert(Everloot:ScanReady(), 'the scan action becomes available after a usable partial sample')
assert(Everloot.auctionSamplePending, 'a completed shared sample is ready to save')
for i=2,#calls do assert(calls[i].at-calls[i-1].at>=1,'requests paced') end
''')
from protocol_schema import check_all
check_all(lua)

lua = runtime()
lua.execute("""
GetRealmName = function() return '' end
UnitGUID = function() return 'Player-123-5678' end
UnitClass = function() return 'Mage', 'MAGE' end
UnitLevel = function() return 40 end
UnitExists = function() return true end
UnitFactionGroup = function() return 'Horde' end
fire('AUCTION_HOUSE_SHOW')
Everloot:StartScan(); tick(1)
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
assert(not Everloot:Scanning())
assert(not EverlootDB.records.auction_scan and not EverlootDB.records.auction_snapshot, 'the sample is private')
""")
lua.execute((ROOT / "modules/prices.lua").read_text(encoding="utf-8"))
lua.execute("""
local E = Everloot
assert(E.PriceLines(nil, 2589)[1].text:find('Your partial sample: min 1s 0c', 1, true))
assert(E:OwnScan(nil, nil, nil, true) == nil, 'a sample does not become a full scan for valuations')
""")

for replicate in ["function() call('replicate') end", "function() error('unsupported') end"]:
    lua=runtime(replicate)
    lua.execute('''
Everloot:StartScan()
if countCalls('replicate') == 1 then
 fire('AUCTION_HOUSE_THROTTLED_MESSAGE_DROPPED')
 tick(89)
 assert(countCalls('browse') == 0 and Everloot:Scanning(), 'a throttle notice leaves the full scan waiting')
 tick(2)
 assert(printed[#printed]:find('reported Auction House throttling', 1, true))
else tick(1) end
assert(countCalls('browse')==1,'timeout or throw falls back')
fire('REPLICATE_ITEM_LIST_UPDATE')
assert(Everloot:Scanning(),'late replicate does not replace fallback')
fire('AUCTION_HOUSE_CLOSED'); tick(100)
assert(not Everloot:Scanning() and EverlootDB.lastScanAt==nil,'close refunds unused attempt')
''')

lua=runtime()
lua.execute('''
ready=false; Everloot:StartScan(); tick(3); assert(#calls==0,'throttle blocks requests')
ready=true; tick(1); browseFull=false
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
assert(countCalls('moreBrowse')==1)
browseFull=true; fire('AUCTION_HOUSE_BROWSE_RESULTS_ADDED'); tick(1)
itemFull=false; fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
assert(countCalls('moreItem')==1)
itemFull=true; fire('ITEM_SEARCH_RESULTS_ADDED',key); tick(1)
commodityFull=false; fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
assert(countCalls('moreCommodity')==1)
commodityFull=true; fire('COMMODITY_SEARCH_RESULTS_ADDED',765); tick(1)
assert(#EverlootDB.records.auction_scan==3,'cumulative result pages not duplicated')
''')

lua=runtime()
lua.execute('''
C_AuctionHouse.GetItemSearchResultInfo=function() error('bad row') end
Everloot:StartScan(); tick(1); fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
assert(not Everloot:Scanning() and #EverlootDB.records.auction_scan==1,'one item failure does not stop others')
''')

lua=runtime()
lua.execute('''
Everloot:StartScan(); tick(1)
EverlootDB.toggles.auctions=false; tick(1); tick(100)
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
assert(not Everloot:Scanning() and EverlootDB.lastScanAt==nil and #calls==1,'off stops queued work')
EverlootDB.toggles.auctions=true; Everloot:StartScan(); tick(1)
assert(countCalls('browse')==2,'cancelled timer cannot cancel next scan')
ready=false; tick(100)
assert(not Everloot:Scanning() and EverlootDB.lastScanAt==nil,'absolute deadline refunds no results')
''')
lua=runtime()
lua.execute("""
-- Secret values are treated as missing before comparison, arithmetic or serialization.
secret={}; issecretvalue=function(value) return value==secret end
itemRows[1].quantity=secret; itemRows[2].buyoutAmount=secret
commodityRows[2]={itemID=765,auctionID=3,quantity=3,unitPrice=33}
Everloot:StartScan(); tick(1); fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
fire('ITEM_SEARCH_RESULTS_UPDATED',{itemID=2589,itemLevel=0,itemSuffix=1,battlePetSpeciesID=0})
assert(not EverlootDB.records.auction_scan,'full key identity must match')
fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
assert(#EverlootDB.records.auction_scan==1,'secret rows skipped; repeated auction ID is not counted twice')
""")

lua=runtime()
lua.execute("""
browse={}
for i=1,50 do browse[i]={itemKey={itemID=i,itemLevel=0,itemSuffix=0,battlePetSpeciesID=0}} end
browseFull=false; itemFull=false
Everloot:StartScan(); tick(1); fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
for i=1,100 do
 tick(1)
 local c=calls[#calls]
 if c.name=='moreItem' or c.name:match('^search') then
  local itemID=tonumber(c.name:match('^search(%d+)'))
  if itemID then activeKey={itemID=itemID,itemLevel=0,itemSuffix=0,battlePetSpeciesID=0} end
  fire('ITEM_SEARCH_RESULTS_UPDATED',activeKey)
 end
end
assert(not Everloot:Scanning() and #calls<=40,'request cap ends fallback')
assert(countCalls('moreBrowse')==0,'twenty keys never query all browse pages')
assert(countCalls('search21')==0,'key cap')
assert(not EverlootDB.records.auction_snapshot)
""")

lua=runtime()
lua.execute("""
Everloot:StartScan(); tick(1); fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
itemFull=false
C_AuctionHouse.RequestMoreItemSearchResults=function() call('moreItem'); itemFull=true; return true end
fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
assert(#EverlootDB.records.auction_scan==2,'already complete pagination return does not need an event')
""")

lua=runtime("function() call('replicate') end")
lua.execute("""
C_AuctionHouse.GetNumReplicateItems=function() return 0 end
Everloot:StartScan(); fire('REPLICATE_ITEM_LIST_UPDATE')
assert(not Everloot:Scanning() and EverlootDB.lastScanAt==nil,'no usable replicate results refund too')
assert(Everloot.lastAuctionScanIssue == 'WoW returned an empty full list.')
""")

lua=runtime("function() call('replicate') end")
lua.execute("""
Everloot:StartScan(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(1)
assert(countCalls('browse')==1,'replicate result API error falls back safely')
""")

lua=runtime()
lua.execute("""
-- Partial samples are pruned like full scans: before a sample stores its first row, only the newest earlier
-- sample of that realm stays, so two 1,000-row samples cannot fill the 2,000-row cap and make the next report "stored 0".
Everloot.MAX_ROWS_PER_KIND=9
local function sample(realm,at)
 GetRealmName=function() return realm end
 date=function() return at end
 EverlootDB.lastScanAt=nil
 Everloot:StartScan(); tick(1); fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
 fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
 fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
 assert(not Everloot:Scanning())
 return printed[#printed]
end
sample('Elsewhere','2026-10-30T00:00:00Z')
sample('Forever','2026-10-31T00:00:00Z')
sample('Forever','2026-10-31T01:00:00Z')
assert(#EverlootDB.records.auction_scan==9,'two samples of a realm fit beside another realm')
EverlootDB.paused={auction_scan=true}
local said=sample('Forever','2026-10-31T02:00:00Z')
assert(said:find('stored 3 search rows'),'a third sample still stores: '..said)
local rows=EverlootDB.records.auction_scan
assert(#rows==9,'the oldest sample of the realm left the file: '..#rows)
for i=1,3 do assert(rows[i].realm=='Elsewhere','another realm is untouched') end
for i=4,6 do assert(rows[i].capturedAt=='2026-10-31T01:00:00Z','the newest earlier sample stays') end
for i=7,9 do assert(rows[i].capturedAt=='2026-10-31T02:00:00Z','the new sample follows it') end
assert(not (EverlootDB.paused and EverlootDB.paused.auction_scan),'a pruned kind is not paused')
""")
check_all(lua)

# A fake house whose full list can be read: three items, one listing each.
LATE_HOUSE = """
replicateRows={{'Linen Cloth',20,2000,2589},{'Silk Cloth',5,500,4306},{'Wool Cloth',3,300,2592}}
function serveFullList() C_AuctionHouse.GetNumReplicateItems=function() return #replicateRows end end
C_AuctionHouse.GetReplicateItemInfo=function(i)
 local r=replicateRows[i]
 return r[1],nil,r[2],nil,nil,nil,nil,nil,nil,r[3],nil,nil,nil,nil,nil,nil,r[4],true
end
"""

# AC-1: the full list arrives at 95 s, after the 90 s switch to the sample. It stops the sample and is read as a
# full scan of all its rows; the sample's rows are not kept beside it.
lua = runtime("function() call('replicate') end")
lua.execute(LATE_HOUSE)
lua.execute("""
Everloot:StartScan(); tick(91)
assert(countCalls('browse')==1 and Everloot:Scanning(),'the sample started after the 90 s wait')
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
fire('ITEM_SEARCH_RESULTS_UPDATED',key)
assert(#EverlootDB.records.auction_scan==2,'the sample stored rows before the list came')
tick(3)
serveFullList(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(5)
assert(not Everloot:Scanning(),'the late list was read to the end')
local snap=EverlootDB.records.auction_snapshot
assert(snap and #snap==1 and #snap[1].items==3,'a full scan of all three items')
assert(#(EverlootDB.records.auction_scan or {})==0,'the sample rows of this scan are not kept as a separate sample')
assert(EverlootDB.lastScans.Forever,'the late list counts as the full scan of this realm')
assert(not Everloot.auctionSamplePending and not Everloot.lastAuctionScanRefresh,'no sample is left to save or report')
assert(printed[#printed]:find('scanned 3 items on Forever',1,true),printed[#printed])
local requests=#calls; tick(120)
assert(#calls==requests,'the sample sends nothing after the list took over')
local entries=EverlootDB.scanLog.entries
assert(#entries==1 and entries[1].outcome=='late full' and entries[1].rows==3 and entries[1].waited==95,
 'logged as a late full list after 95 s')
-- A list that arrives after the scan ended does nothing: no unrequested scan.
fire('REPLICATE_ITEM_LIST_UPDATE'); tick(5)
assert(not Everloot:Scanning() and #EverlootDB.records.auction_snapshot==1 and #EverlootDB.scanLog.entries==1)
""")
check_all(lua)

# AC-2 and AC-3: no full list ever comes. The sample runs exactly as before (an unreadable or empty late list does
# not stop it) and its chat line says how many items got new prices and that the rest were not refreshed.
lua = runtime("function() call('replicate') end")
lua.execute("""
Everloot:StartScan(); tick(91)
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
fire('REPLICATE_ITEM_LIST_UPDATE')
assert(Everloot:Scanning(),'an unreadable late list leaves the sample running')
C_AuctionHouse.GetNumReplicateItems=function() return 0 end
fire('REPLICATE_ITEM_LIST_UPDATE')
assert(Everloot:Scanning(),'an empty late list leaves the sample running')
fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
assert(not Everloot:Scanning() and #EverlootDB.records.auction_scan==3 and not EverlootDB.records.auction_snapshot)
assert(countCalls('browse')==1 and countCalls('search2589')==1 and countCalls('search765')==1,'same requests as before')
local line=printed[#printed]
assert(line:find('stored 3 search rows',1,true),line)
assert(line:find('New prices for 2 items; all other prices were not refreshed and keep their earlier age.',1,true),line)
assert(line:find('No full scan on this realm yet.',1,true),line)
assert(Everloot.lastAuctionScanIssue=='Captured a partial sample. The full list timed out.')
local e=EverlootDB.scanLog.entries[1]
assert(e.outcome=='sample after timeout' and e.rows==3 and e.waited==90 and e.sincePrevious==nil,'logged as a sample after timeout')
""")
check_all(lua)

# AC-2: the request cap and the 90 s sample limit hold when the sample follows a full-list timeout.
lua = runtime("function() call('replicate') end")
lua.execute("""
browse={}
for i=1,50 do browse[i]={itemKey={itemID=i,itemLevel=0,itemSuffix=0,battlePetSpeciesID=0}} end
browseFull=false; itemFull=false
Everloot:StartScan(); tick(91); fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED')
for i=1,100 do
 tick(1)
 local c=calls[#calls]
 if c.name=='moreItem' or c.name:match('^search') then
  local itemID=tonumber(c.name:match('^search(%d+)'))
  if itemID then activeKey={itemID=itemID,itemLevel=0,itemSuffix=0,battlePetSpeciesID=0} end
  fire('ITEM_SEARCH_RESULTS_UPDATED',activeKey)
 end
end
assert(not Everloot:Scanning() and countCalls('replicate')==1 and #calls-1<=40,'request cap ends the sample after a timeout')
assert(countCalls('search21')==0,'key cap')
""")

# Throttle: the sample is logged as one after throttling, and a late list still wins.
lua = runtime("function() call('replicate') end")
lua.execute(LATE_HOUSE)
lua.execute("""
Everloot:StartScan(); fire('AUCTION_HOUSE_THROTTLED_MESSAGE_DROPPED'); tick(91)
serveFullList(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(5)
assert(EverlootDB.scanLog.entries[1].outcome=='late full' and #EverlootDB.records.auction_snapshot[1].items==3)
Everloot:StartScan(); fire('AUCTION_HOUSE_THROTTLED_MESSAGE_DROPPED')
C_AuctionHouse.GetNumReplicateItems=function() error('no list') end
tick(91); fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
fire('ITEM_SEARCH_RESULTS_UPDATED',key); tick(1)
fire('COMMODITY_SEARCH_RESULTS_UPDATED',765); tick(1)
local e=EverlootDB.scanLog.entries[2]
assert(e.outcome=='sample after throttle' and e.sincePrevious==1,'second request about a minute after the first')
assert(printed[#printed]:find('Last full scan on this realm: 3 min ago.',1,true),'the late full scan 3 minutes earlier: '..printed[#printed])
""")

# A late list replaces the sample only once its full scan is saved. Until then the sample, and any earlier sample
# its first row pushed out, stay in the file.
SAMPLED = """
Everloot:StartScan(); tick(91)
fire('AUCTION_HOUSE_BROWSE_RESULTS_UPDATED'); tick(1)
fire('ITEM_SEARCH_RESULTS_UPDATED',key)
"""
SAMPLE_KEPT = """
assert(not Everloot:Scanning(),'the scan ended')
local rows=EverlootDB.records.auction_scan
assert(#rows==2 and rows[1].capturedAt=='2026-10-31T00:00:00Z','the two sample rows are kept: '..#rows)
local e=EverlootDB.scanLog.entries[#EverlootDB.scanLog.entries]
assert(e.outcome=='sample after timeout' and e.rows==2 and e.waited==90,'logged as the sample it is: '..e.outcome)
assert(Everloot.auctionSamplePending and Everloot.lastAuctionScanRefresh:find('New prices for 1 item;',1,true))
"""
cases = {
    "rows with no buyout": "C_AuctionHouse.GetReplicateItemInfo=function() return nil end",
    "snapshot store full": "EverlootDB.records.auction_snapshot={{},{}}; Everloot.MAX_ROWS_PER_KIND=2",
    "second part rejected": "EverlootDB.records.auction_snapshot={}; Everloot.SCAN_PART_ITEMS=1; Everloot.MAX_ROWS_PER_KIND=1",
}
for name, setup in cases.items():
    lua = runtime("function() call('replicate') end")
    lua.execute(LATE_HOUSE + SAMPLED + "assert(#EverlootDB.records.auction_scan==2)\n" + setup + """
local before=#(EverlootDB.records.auction_snapshot or {})
serveFullList(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(10)
assert(#(EverlootDB.records.auction_snapshot or {})==before,'no new or half snapshot is left')
assert(not (EverlootDB.lastScans or {}).Forever,'no full scan is recorded')
""" + SAMPLE_KEPT)
    print('late list kept the sample:', name)

# A later part rejected at capacity is taken back with the parts before it: the slots are free again, so the
# snapshot store is not left marked paused, status says so, and the next scan saves normally.
lua = runtime("function() call('replicate') end")
lua.execute(LATE_HOUSE + """
EverlootDB.records.auction_snapshot={{realm='Elsewhere',scanId='prior'}}
Everloot.SCAN_PART_ITEMS=1
""" + SAMPLED + """
Everloot.MAX_ROWS_PER_KIND=3
serveFullList(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(10)
assert(#EverlootDB.records.auction_snapshot==1 and #EverlootDB.records.auction_scan==2,'parts taken back, sample kept')
assert(not (EverlootDB.paused or {}).auction_snapshot,'not left paused below capacity')
assert(not Everloot:Status():find('auction_snapshot: collection paused',1,true),'status does not say paused')
Everloot.SCAN_PART_ITEMS=3
Everloot:StartScan(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(10)
assert(#EverlootDB.records.auction_snapshot==2 and EverlootDB.lastScans.Forever,'the next scan saves normally')
assert(not (EverlootDB.paused or {}).auction_snapshot and not Everloot:Status():find('collection paused',1,true))
""")

# A store already full before the late list is still reported as paused: nothing was taken back.
lua = runtime("function() call('replicate') end")
lua.execute(LATE_HOUSE + SAMPLED + """
EverlootDB.records.auction_snapshot={{},{}}; Everloot.MAX_ROWS_PER_KIND=2
serveFullList(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(10)
assert(EverlootDB.paused.auction_snapshot and Everloot:Status():find('auction_snapshot: collection paused',1,true))
""")

# The house closes while the late list waits for item data: the sample is still the result.
lua = runtime("function() call('replicate') end")
lua.execute(LATE_HOUSE + SAMPLED + """
C_AuctionHouse.GetReplicateItemInfo=function() return nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,false end
serveFullList(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(0.5)
assert(Everloot:Scanning(),'the late list waits for item data')
fire('AUCTION_HOUSE_CLOSED')
""" + SAMPLE_KEPT)

# A good late full scan drops only this scan's sample rows: an earlier sample its first row pushed out comes back.
lua = runtime("function() call('replicate') end")
lua.execute(LATE_HOUSE + """
EverlootDB.records.auction_scan={
 {realm='Forever',capturedAt='2026-10-30T00:00:00Z',itemId=1,eventId='previous-a'},
 {realm='Forever',capturedAt='2026-10-30T01:00:00Z',itemId=1,eventId='previous-b'},
 {realm='Other',capturedAt='2026-10-29T00:00:00Z',itemId=1,eventId='other-realm'}}
""" + SAMPLED + """
assert(#EverlootDB.records.auction_scan==4,'the sample pushed out the oldest earlier sample')
serveFullList(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(10)
assert(#EverlootDB.records.auction_snapshot==1 and EverlootDB.scanLog.entries[1].outcome=='late full')
local ids={}
for _,r in ipairs(EverlootDB.records.auction_scan) do ids[r.eventId]=true end
assert(#EverlootDB.records.auction_scan==3 and ids['previous-a'] and ids['previous-b'] and ids['other-realm'],
 'every earlier sample is kept, only this scan\\'s rows left')
""")

# A damaged log time is skipped in /everloot status, with a clock that rejects it as the real one may.
lua = runtime()
lua.execute("""
date=function(fmt,t)
 if t and (t~=t or t<0 or t>4102444800) then error('time out of range') end
 return t and '2026-10-31 00:00' or '2026-10-31T00:00:00Z'
end
EverlootDB.scanLog={entries={{at=1000,outcome='full',waited=1,rows=3},{at=1e100,outcome='full'},{at=-5,outcome='stopped'}}}
local ok,status=pcall(function() return Everloot:Status() end)
assert(ok,'status survives a damaged log: '..tostring(status))
local lines={}
for line in status:gmatch('[^\\n]+') do if line:find('auction scan',1,true) then lines[#lines+1]=line end end
assert(#lines==1 and lines[1]:find('3 rows stored',1,true),'only the readable entry is shown: '..#lines)
""")

# AC-4: the scan log keeps the last 10 outcomes, survives a missing or older saved file, is never an upload record,
# and /everloot status shows the newest 3.
for saved in ["", "EverlootDB={installId='old',toggles={auctions=true},records={}}",
              "EverlootDB={toggles={auctions=true},records={},scanLog={{at=1,outcome='full'}}}",
              "EverlootDB={toggles={auctions=true},records={},scanLog={entries={'bad',{outcome='full'}},lastRequestAt='x'}}"]:
    lua = runtime("function() call('replicate') end", saved)
    lua.execute("""
assert(not Everloot:Status():find('auction scan',1,true),'no scan, no log lines')
C_AuctionHouse.GetNumReplicateItems=function() return 0 end
for i=1,12 do Everloot:StartScan(); fire('REPLICATE_ITEM_LIST_UPDATE'); tick(120) end
Everloot:StartScan(); fire('AUCTION_HOUSE_CLOSED')
local entries=EverlootDB.scanLog.entries
assert(#entries==10,'at most 10 entries: '..#entries)
assert(entries[10].outcome=='stopped' and entries[9].outcome=='full' and entries[9].sincePrevious==2)
local lines={}
for line in Everloot:Status():gmatch('[^\\n]+') do if line:find('auction scan',1,true) then lines[#lines+1]=line end end
assert(#lines==3,'status shows the last three: '..#lines)
assert(lines[1]:find('stopped',1,true) and lines[2]:find('full, waited 0 s, 2 min after the previous full-list request, 0 rows stored',1,true),lines[2])
for kind,rows in pairs(EverlootDB.records) do
 assert(kind~='scanLog','the log is not a record kind')
 for _,r in ipairs(rows) do assert(r.outcome==nil and r.sincePrevious==nil,'no log field in an upload row') end
end
""")
    check_all(lua)

print('Lua 5.1 auction fallback: explicit click, actual partial rows, bounded pages/throttle, timeout, cancellation, no trading')
