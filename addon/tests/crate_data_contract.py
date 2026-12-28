"""The crate list the addon ships (crate_data.lua): exactly what scripts/build-crate-data.py makes from the site's crate
file, labelled unconfirmed and stamped with its build. Nothing in the addon reads it yet.
"""
import copy
import importlib.util
import json
import re

from lupa.lua51 import LuaRuntime
from window_world import root

spec = importlib.util.spec_from_file_location("build_crate_data", root.parent / "scripts" / "build-crate-data.py")
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

source = json.loads(builder.SOURCE.read_text(encoding="utf-8"))
shipped = builder.OUT.read_text(encoding="utf-8")


def load(text):
    """The file as the game loads it, with nothing but the addon's own table to use."""
    lua = LuaRuntime()
    return lua.execute("local source = ...; local env = { Everloot = {} }; local run = assert(loadstring(source)); setfenv(run, env); run()\n"
                       "for key in pairs(env) do assert(key == 'Everloot', key) end\n"
                       "for key in pairs(env.Everloot) do assert(key == 'CRATE_DATA', key) end\n"
                       "return env.Everloot.CRATE_DATA", text)


def bundles(data):
    return {crate: [[b[1], b[2]] for b in rows.values()] for crate, rows in data.crates.items()}


# --- The addon file and the site's file say the same thing ---------------------------------------------------------------
assert shipped == builder.render(source), "crate_data.lua differs from client-crates.json: run python scripts/build-crate-data.py"
data = load(shipped)
assert bundles(data) == {int(crate): row["bundles"] for crate, row in source["crates"].items()}
assert data.label == "Found in game files, unconfirmed" and data.build == source["build"]["version"]
assert data.buildConfig == source["build"]["buildConfig"] and data.credit == source["credit"] and "© Blizzard Entertainment" in data.credit
assert data.source == "web/src/data/game-data/client-crates.json" and (root.parent / data.source).is_file()
assert data.generator == "scripts/build-crate-data.py" and (root.parent / data.generator).is_file()

# --- What the source leaves out stays out, with how many and why ---------------------------------------------------------
assert dict(data.skipped.items()) == {int(crate): why for crate, why in source["skipped"].items()}
assert data.skippedCount == len(source["skipped"]) and data.crateCount == len(source["crates"])
assert not set(data.skipped.keys()) & set(data.crates.keys())

# --- Only these fields, and numbers alone in the list: no names, prices, rewards or calls --------------------------------
assert set(data.keys()) == {"label", "credit", "build", "buildConfig", "source", "generator", "crateCount", "skippedCount", "skipped", "crates"}
listed = shipped[shipped.index("  crates = {\n") + len("  crates = {\n"):]
assert re.fullmatch(r"(?:    \[\d+\] = \{ \{ \d+, \d+ \}(?:, \{ \d+, \d+ \})* \},\n)+  \},\n\}\n", listed)

# --- A new game build, a changed count, a new or a dropped crate each make another file ----------------------------------
first, left_out = next(iter(source["crates"])), next(iter(source["skipped"]))
for change in (lambda t: t["build"].update(version="1.60.1.99999"), lambda t: t["crates"][first]["bundles"][0].__setitem__(1, 21),
               lambda t: t["crates"].update({"999999": {"spell": 1, "bundles": [[1, 1]]}}), lambda t: t["crates"].pop(first),
               lambda t: t["skipped"].clear()):
    other = copy.deepcopy(source)
    change(other)
    assert builder.render(other) != shipped, "the comparison above would not notice this change"

# --- The script stops on what it does not know ---------------------------------------------------------------------------
for change in (lambda t: t.update(label="Confirmed"), lambda t: t.update(schema="everloot.client-crates/2"), lambda t: t["crates"].clear(),
               lambda t: t["crates"][first].update(bundles=[]), lambda t: t["crates"][first]["bundles"][0].__setitem__(1, 1.5),
               lambda t: t["crates"][first]["bundles"][0].__setitem__(0, "A name"), lambda t: t["crates"].update({"A name": t["crates"][first]}),
               lambda t: t["skipped"].update({first: "both"}), lambda t: t["skipped"].update({left_out: ""}),
               lambda t: t["skipped"].update({left_out: " \t\n"}), lambda t: t["skipped"].update({left_out: None})):
    other = copy.deepcopy(source)
    change(other)
    try:
        builder.render(other)
    except SystemExit:
        continue
    raise AssertionError("a crate file it does not know was turned into addon data")

# --- Loaded before the crate page, and read by nothing yet: the planner that will use it is not in the addon -------------
toc = (root / "Everloot.toc").read_text(encoding="utf-8").splitlines()
assert toc.count("modules\\crate_data.lua") == 1 and toc.index("modules\\crate_data.lua") < toc.index("modules\\crates.lua")
readers = [path.name for path in [root / "core.lua", *(root / "modules").glob("*.lua")] if "CRATE_DATA" in path.read_text(encoding="utf-8")]
assert readers == ["crate_data.lua"], readers

print(f"crate data: {data.crateCount} crates, {data.skippedCount} left out, build {data.build}: PASS")
