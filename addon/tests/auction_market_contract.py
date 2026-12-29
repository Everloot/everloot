"""One answer everywhere for "which market do auction prices come from, and is its price file still being checked".

core.lua answers it: E.CurrentAuctionMarket for a screen, E.MarketAt for a page that keeps the market it was drawn for,
E.MarketChecking for the check itself. A screen that works the market out from a realm name gets another answer while a
price file is being checked, and can then recommend from prices that are about to change. So this reads the sources and
fails when a file starts naming the realm or the market another way.
Run: python addon/tests/auction_market_contract.py
"""

import re
from collections import Counter
from pathlib import Path

root = Path(__file__).parents[1]

HELP = ("A screen that shows or compares auction prices takes its market from E.CurrentAuctionMarket(), and a price that "
        "is saved goes to E.AuctionMarketsToSave(). If this use is about the character or the realm and reads no price, "
        "add it to the list in this test and say what it is for.")

# Who asks for the shared market. "reads": takes prices from it. "session": only keeps something until logout under it.
SHARED = {
    "auctionmarket": "reads", "auctiontab": "reads", "crates": "reads", "deallists": "reads", "disenchant_review": "reads",
    "farm_suggest": "reads",
    "native_crafting": "reads", "native_recipes": "reads", "prices": "reads", "sell_presets": "session", "sellcheck": "reads",
    "shopping": "reads", "shuffles": "reads", "view_gold": "reads", "view_profession_leveling": "reads",
    "view_professions": "reads",
}

# Every other name that says where the player is or which market counts: the files that may use it, and how many times.
ELSEWHERE = {
    # The rule itself, and the pages that hold on to the market they were drawn for.
    "ForeverAuctionMarket": {"core": 2, "auctions": 1, "prices": 1},
    "AuctionMarketHere": {"core": 5, "gph": 2, "view_professions": 1},
    "MarketAt": {"core": 4, "gph": 1, "view_professions": 2},
    "MarketChecking": {"core": 1, "auctiontab": 2, "deallists": 1},
    "AuctionPlace": {"core": 1, "auctionmarket": 2, "sell_presets": 1, "shopping": 4, "view_profession_leveling": 4},
    "AuctionMarketsToSave": {"core": 1, "auction_seen": 1},
    # The realm: characters, rosters, ledgers, labels and the scan's own record. One price is looked up by it, the only
    # gph.lua reads it for the realm a farming session was on, so that Your zones counts this realm's sessions only. One
    # price is looked up by it, the only
    # exception to the rule: view_gold's receipt compares a finished sale with the player's own scans of that day. That is
    # a record of the past, so the market prices come from today must not decide where it looks (view_gold_contract.py).
    "CurrentRealm": {"core": 2, "auctionmarket": 2, "disenchant": 1, "flight": 1, "gold": 1, "gph": 2, "ledger": 1,
                     "native_crafting": 3, "plan": 1, "player_progress": 1, "prices": 4, "sell_presets": 1, "view_gold": 1, "view_guilds": 1,
                     "view_profession_leveling": 1, "window": 1},
    "LiveRealm": {"core": 3, "ask": 1, "auctions": 2, "census": 1, "guild": 1, "link": 1, "players": 2, "prices": 2, "pulls": 1},
    "RealmIdentity": {"core": 3, "farm": 1, "gold": 1, "gph": 2, "roster": 2},
    "GetRealmName": {"core": 2, "census": 1, "link": 1, "players": 1, "pulls": 1, "report": 1},
    # Which house's scans exist: the scanner writes it and the price reader reads it.
    "houseScans": {"core": 4, "auctions": 7, "prices": 2},
}


def code(text: str) -> str:
    text = re.sub(r"--\[(=*)\[.*?\]\1\]", "", text, flags=re.S)
    return re.sub(r"--[^\n]*", "", text)


def names(text: str) -> Counter:
    return Counter(re.findall(r"[A-Za-z_]\w*", code(text)))


def problems(sources: dict[str, str]) -> list[str]:
    found, used = [], {name: names(text) for name, text in sources.items()}
    for name, count in used.items():
        if count["CurrentAuctionMarket"] and name != "core" and name not in SHARED:
            found.append(f"{name}.lua asks for the shared market: add it to SHARED as a reader, with a case in "
                         "price_check_contract.py for what it shows while prices are being checked")
        for word, allowed in ELSEWHERE.items():
            if count[word] != allowed.get(name, 0):
                found.append(f"{name}.lua uses {word} {count[word]} times, this test knows {allowed.get(name, 0)}. {HELP}")
    for name in SHARED:
        if not used.get(name, {}).get("CurrentAuctionMarket"):
            found.append(f"{name}.lua no longer asks for the shared market. {HELP}")
    return found


sources = {path.stem: path.read_text(encoding="utf-8") for path in [root / "core.lua", *sorted((root / "modules").glob("*.lua"))]}
wrong = problems(sources)
assert not wrong, "\n".join(wrong)

# The check itself: a new screen that picks its market in any other way is caught, and one that follows the rule is named too.
for body in ("local realm = E.CurrentRealm()", "local realm = E.LiveRealm()", "local realm = GetRealmName()",
             "local realm = E.RealmIdentity()",
             "local market = E.ForeverAuctionMarket()", "local at = E.AuctionMarketHere(); local m = at.realm",
             "local s = EverlootDB.houseScans", "local realm = E.CurrentAuctionMarket()", "local place = E.AuctionPlace()"):
    assert problems({**sources, "new_screen": "local E = Everloot\n" + body}), f"not caught: {body}"
assert problems({**sources, "crates": sources["crates"].replace("CurrentAuctionMarket", "CurrentRealm")})
# The one exception is that line of view_gold: a second realm lookup there is caught, and so is the receipt on today's market.
receipt = "pcall(S.SaleComparison, E.CurrentRealm(), "
assert sources["view_gold"].count(receipt) == 1, "the receipt reads the player's own scans of the sale's day by realm"
assert problems({**sources, "view_gold": sources["view_gold"].replace(receipt, receipt.replace("CurrentRealm", "CurrentAuctionMarket"))})
assert problems({**sources, "view_gold": sources["view_gold"] + "\nlocal realm = E.CurrentRealm()"})
assert not problems({**sources, "new_screen": "-- E.CurrentRealm() is not read here\nlocal E = Everloot"})

print(f"Auction market: {len(SHARED)} files take one market from core.lua, and a new way to pick it is caught")
