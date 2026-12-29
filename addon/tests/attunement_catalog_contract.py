"""Both clients receive the same reviewed quest and release definitions."""
import json
from pathlib import Path

from lupa import LuaRuntime


addon = Path(__file__).resolve().parents[1]
catalog = json.loads((addon / "data/attunements.json").read_text(encoding="utf-8"))
lua = LuaRuntime(unpack_returned_tuples=True)
namespace = lua.table()
lua.globals().Everloot = namespace
lua.execute((addon / "modules/attunement_data.lua").read_text(encoding="utf-8"), "Everloot", lua.table())


def assert_same(actual, expected):
    if isinstance(expected, dict):
        assert set(actual.keys()) == set(expected), expected
        for key, value in expected.items():
            assert_same(actual[key], value)
    elif isinstance(expected, list):
        assert len(actual) == len(expected), expected
        for index, value in enumerate(expected, start=1):
            assert_same(actual[index], value)
    else:
        assert actual == expected, (actual, expected)


assert_same(namespace.AttunementData, catalog)

chains = {chain["id"]: chain for chain in catalog}
assert len(chains) == len(catalog)
onyxia = chains["onyxia"]
assert onyxia["entryItem"]["id"] == 16309
routes = {route["faction"]: route for route in onyxia["routes"]}
assert set(routes) == {"Alliance", "Horde"}
assert routes["Alliance"]["finish"] == [6502]
assert routes["Horde"]["finish"] == [6602]
axtroz = next(step for step in routes["Horde"]["steps"] if step["id"] == 6585)
assert set(axtroz["allOf"]) == {6582, 6583, 6584}

for chain in catalog:
    assert chain["sources"], chain["id"]
    if not chain["routes"]:
        assert chain["opensAt"] and "entryItem" not in chain, chain["id"]
    assert not chain.get("noAttunement") or (chain["kind"] == "raid" and not chain["routes"]), chain["id"]
    # Every raid in the catalog is open, so no line may announce one.
    assert "opening" not in chain["unlocks"].lower() and "opens" not in chain["unlocks"].lower(), chain["unlocks"]
    for route in chain["routes"]:
        seen = set()
        for step in route["steps"]:
            assert step["id"] not in seen, step
            assert (set(step.get("allOf", [])) | set(step.get("anyOf", []))) <= seen, step
            seen.add(step["id"])
        assert set(route.get("finish", [])) <= seen, route["faction"]

# Enriched from the pfQuest 1.12 data (scripts/enrich-attunement-data.py): every step the database holds has its
# minimum level, and the giver's zone where the catalog names none. The Forever-only Horde opener (98325) and the
# Felwood Ancients, which the database places nowhere, are the known gaps.
UNPLACED = {98325, 7632, 7633, 7634, 7635, 7636}
steps = [step for chain in catalog for route in chain["routes"] for step in route["steps"]]
assert len(steps) >= 80, len(steps)
missing_level = [s["id"] for s in steps if "minLevel" not in s]
assert missing_level == [98325], missing_level
missing_zone = [s["id"] for s in steps if "location" not in s and s["id"] not in UNPLACED]
assert missing_zone == [], missing_zone
assert sum(1 for s in steps if "coords" in s and "mapId" in s) >= 50, "half the steps carry a waypoint"
for s in steps:
    if "coords" in s:
        assert len(s["coords"]) == 2 and all(0 <= c <= 100 for c in s["coords"]), s["id"]
    assert s.get("action") in {"talk", "deliver", "kill", "collect", "use", "escort"}, s["id"]
leaders = next(s for s in steps if s["id"] == 914)
assert all(n in leaders["instruction"] for n in ("Lord Cobrahn", "Lady Anacondra", "Lord Pythas", "Lord Serpentis")), leaders["instruction"]

assert [c["id"] for c in catalog if c.get("noAttunement")] == ["barrow-deeps", "hyjal-summit"]

class_chains = [chain for chain in catalog if chain["kind"] == "class"]
assert [c["id"] for c in class_chains] == ["warlock-felsteed", "warlock-dreadsteed", "paladin-charger", "hunter-rhokdelar", "priest-benediction", "mage-wand"]
for chain in class_chains:
    assert chain["start"]["class"] in {"WARLOCK", "PALADIN", "HUNTER", "PRIEST", "MAGE"} and chain["start"]["minLevel"] >= 30, chain["id"]
    assert chain["unlocks"] and any("pfQuest" in source for source in chain["sources"]), chain["id"]
    assert len(chain["routes"]) == 1 and chain["routes"][0]["finish"], chain["id"]
    for step in chain["routes"][0]["steps"]:
        assert step["instruction"] and step["minLevel"] and step["questLevel"], step["id"]
felsteed = chains["warlock-felsteed"]["routes"][0]["steps"]
assert set(felsteed[-1]["anyOf"]) == {3631, 4487, 4488, 4489}, "four city givers lead to Strahad"
assert chains["paladin-charger"]["routes"][0]["faction"] == "Alliance"
assert chains["warlock-dreadsteed"]["start"]["minLevel"] == 60 and chains["mage-wand"]["start"]["minLevel"] == 30

print("Attunement catalog contract PASS")
