"""Run with: python addon/tests/gather_zones_contract.py

gather_zones.lua, the zones the suggested farms start with: only zones three or more installs agree on, no position,
the day of the data, and only items the list may name. Also scripts/build-gather-zones.py, which writes it: it reads
the two public gathering pages and stops, writing nothing, on a page that does not read as expected.
"""
import importlib.util
import re
from pathlib import Path

from lupa.lua51 import LuaRuntime

root = Path(__file__).parents[2]
FILE = (root / "addon" / "modules" / "gather_zones.lua").read_text(encoding="utf-8")


def check(text: str) -> dict:
    """Fails on a row the suggested farms may not show, and gives the table back."""
    lua = LuaRuntime()
    lua.execute("Everloot = {}")
    lua.execute(text)
    data = lua.eval("Everloot.GATHER_ZONES")
    assert set(data) == {"asOf", "minInstalls", "zones", "ores", "herbs"}
    assert re.fullmatch(r"20\d\d-[01]\d-[0-3]\d", data["asOf"]), "the day of the data is missing"
    assert data["minInstalls"] == 3
    named = {"ore": set(data["ores"].values()), "herb": set(data["herbs"].values())}
    assert named["ore"] and named["herb"] and not named["ore"] & named["herb"]
    seen = set()
    for zone in data["zones"].values():
        assert set(zone) <= {"map", "kind", "installs", "skill", "nodes", "items"}, "a zone holds more than it may, such as a position"
        for field in set(zone) - {"kind", "nodes", "items"}:
            assert isinstance(zone[field], int), (field, zone[field])
        for field in ("nodes", "items"):
            assert all(isinstance(n, int) for n in zone[field].values()), field
        assert zone["installs"] >= 3, "a zone fewer than three installs agree on"
        assert set(zone["items"].values()) <= named[zone["kind"]]
        assert (zone["map"], zone["kind"]) not in seen
        seen.add((zone["map"], zone["kind"]))
    return data


check(FILE)
assert len(FILE.encode()) < 20_000, "the zone file is meant to stay small"
# The check itself: one row changed to what may not be there fails.
ROW = re.search(r"\{ map = \d+, kind = \"ore\", installs = \d+,", FILE).group()
for bad in [re.sub(r"installs = \d+", "installs = 2", ROW), ROW + " x = 42.1, y = 10.2,", ROW + " spots = { 1 },", ROW.replace("ore", "herb")]:
    try:
        check(FILE.replace(ROW, bad, 1))
    except AssertionError:
        continue
    raise SystemExit(f"the check accepts: {bad}")

# --- The script, on made-up pages.
spec = importlib.util.spec_from_file_location("build_gather_zones", root / "scripts" / "build-gather-zones.py")
script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(script)


def zone(number: int, installs: int, rest: str = "", link: int | None = None) -> str:
    return (f'<li id="gather-zone-{number}" data-zone="{number}"><a href="/database/zones/{link or number}-somewhere">Z</a>'
            f"<p>{installs}<!-- --> installs agree</p>{rest}</li>")


def page(kind: str, *zones: str, count: int | None = None, day: str = "Data as of Dec 28, 2026") -> str:
    count = len(zones) if count is None else count
    return f"<p>{day}</p><b>{count} {kind} zone{'' if count == 1 else 's'}</b><section><ul>{''.join(zones)}</ul></section>"


TIN = '<p>Lowest observed skill 44</p><a href="/database/objects/1732">Tin</a><a href="/database/items/2771">Ore</a><a href="/database/items/2835">Stone</a>'
ore = page("ore", zone(1424, 8, TIN), zone(1411, 3))
herb = page("herb", zone(1424, 4, '<a href="/database/objects/1617">S</a><a href="/database/items/765">S</a>'), day="Data as of Dec 5, 2026")
data = check(script.build(ore, herb))
assert data["asOf"] == "2026-12-05", "the older of the two days"
first, second, third = data["zones"].values()
assert (first["map"], first["installs"], first["skill"], len(first["items"])) == (1411, 3, None, 0), "what is not known stays out"
assert (second["map"], second["skill"], list(second["items"].values())) == (1424, 44, [2771]), "ores only, not the stone"
assert (third["kind"], list(third["items"].values())) == ("herb", [765])
assert len(check(script.build(ore, page("herb")))["zones"]) == 2, "no herb zone is a page the script can read"

for why, bad in {
    "two installs": page("ore", zone(1411, 2)),
    "count": page("ore", zone(1411, 3), count=2),
    "no date": page("ore", zone(1411, 3), day=""),
    "twice": page("ore", zone(1411, 3), zone(1411, 4)),
    "another zone's link": page("ore", zone(1411, 3, link=1424)),
    "not the page": "<html></html>",
}.items():
    try:
        script.build(bad, page("herb"))
    except SystemExit as stop:
        assert "nothing written" in str(stop)
        continue
    raise SystemExit(f"the script accepts a page with: {why}")

print("gather zones contract ok")
