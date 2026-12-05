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
    for route in chain["routes"]:
        seen = set()
        for step in route["steps"]:
            assert step["id"] not in seen, step
            assert (set(step.get("allOf", [])) | set(step.get("anyOf", []))) <= seen, step
            seen.add(step["id"])
        assert set(route.get("finish", [])) <= seen, route["faction"]

print("Attunement catalog contract PASS")
