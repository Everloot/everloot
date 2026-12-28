"""Build addon/modules/crate_data.lua from the site's crate file, web/src/data/game-data/client-crates.json.

Usage: python scripts/build-crate-data.py [--check]

The addon gets, for the build the crate file names: each crate's item id with its bundles as material item id and
count, and the crates that file leaves out with its reason. No item names, prices or rewards, and nothing is filled
in here: a crate the source leaves out stays out (docs/DATA_POLICY.md, "The crate list in the addon").
--check exits 1 when the checked-in file differs from what the crate file gives. addon/tests/crate_data_contract.py
runs the same comparison, so a new game build cannot leave the addon behind.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "web" / "src" / "data" / "game-data" / "client-crates.json"
OUT = ROOT / "addon" / "modules" / "crate_data.lua"
SCHEMA = "everloot.client-crates/1"
LABEL = "Found in game files, unconfirmed"


def whole(value):
    return type(value) is int and 0 < value <= 2147483647


def item_id(key):
    if not (key.isascii() and key.isdigit() and whole(int(key)) and str(int(key)) == key):
        raise SystemExit(f"not an item id: {key!r}")
    return int(key)


def render(table):
    """The Lua file for one parsed crate file. Stops on anything it does not know instead of guessing."""
    if table.get("schema") != SCHEMA or table.get("label") != LABEL:
        raise SystemExit(f"expected schema {SCHEMA!r} with the label {LABEL!r}")
    crates = {item_id(key): crate["bundles"] for key, crate in table["crates"].items()}
    skipped = {item_id(key): reason for key, reason in table["skipped"].items()}
    if not crates:
        raise SystemExit("the crate file lists no crate")
    if crates.keys() & skipped.keys():
        raise SystemExit("a crate is both listed and left out")
    for crate, reason in skipped.items():
        if not isinstance(reason, str) or not reason.strip():
            raise SystemExit(f"crate {crate} is left out without a reason")
    for crate, bundles in crates.items():
        if not bundles or not all(len(b) == 2 and whole(b[0]) and whole(b[1]) for b in bundles):
            raise SystemExit(f"crate {crate} has a bundle that is not an item id and a count")
    quote = lambda text: json.dumps(text, ensure_ascii=False)
    build = table["build"]
    out = [
        "-- The material bundles that fill each Waylaid Crate; found in game files, unconfirmed. Generated: do not edit.",
        "-- Regenerate with: python scripts/build-crate-data.py",
        "-- crates: crate item id = { { material item id, count }, ... }, in the crate text's order; any one bundle fills it.",
        "-- skipped: the crates the source leaves out, with its reason. None is filled in by hand. Valid for `build` only.",
        "local E = Everloot",
        "E.CRATE_DATA = {",
        f"  label = {quote(table['label'])},",
        f"  credit = {quote(table['credit'])},",
        f"  build = {quote(build['version'])},",
        f"  buildConfig = {quote(build['buildConfig'])},",
        f"  source = {quote(SOURCE.relative_to(ROOT).as_posix())},",
        '  generator = "scripts/build-crate-data.py",',
        f"  crateCount = {len(crates)},",
        f"  skippedCount = {len(skipped)},",
        "  skipped = {",
    ]
    out += [f"    [{crate}] = {quote(skipped[crate])}," for crate in sorted(skipped)]
    out += ["  },", "  crates = {"]
    for crate in sorted(crates):
        out.append(f"    [{crate}] = {{ " + ", ".join(f"{{ {item}, {count} }}" for item, count in crates[crate]) + " },")
    out += ["  },", "}"]
    return "\n".join(out) + "\n"


def main():
    if sys.argv[1:] not in ([], ["--check"]):
        raise SystemExit(__doc__)
    table = json.loads(SOURCE.read_text(encoding="utf-8"))
    text = render(table)
    summary = f"{len(table['crates'])} crates, {len(table['skipped'])} left out, build {table['build']['version']}"
    if sys.argv[1:]:
        current = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        if current != text:
            raise SystemExit(f"{OUT.relative_to(ROOT)} differs from {SOURCE.name}; run python scripts/build-crate-data.py")
        print(f"{OUT.relative_to(ROOT)} matches {SOURCE.name}: {summary}")
        return
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"wrote {OUT.relative_to(ROOT)}: {summary}")


if __name__ == "__main__":
    main()
