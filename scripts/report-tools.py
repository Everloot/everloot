"""Write web/src/data/report-tools.json, the "which tool" choices of the player report form (/report).

The addon choices come from docs/ADDON_FEATURES.md, one per row of its Tools table in the inventory's order, so a
tool shows up in the form the release it is listed. The site, Desktop App and data choices are the short lists
below. Run from the repository root: python scripts/report-tools.py [--check]
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INVENTORY = ROOT / "docs" / "ADDON_FEATURES.md"
OUTPUT = ROOT / "web" / "src" / "data" / "report-tools.json"

SITE = ["Search", "Database pages", "Armory", "Rankings", "Auction tools", "Chat", "Guides", "Account", "Gold ledger"]
DESKTOP = ["Sync and uploads", "Prices file", "Guild directory", "Character links"]
DATA = ["Wrong data on a page"]
OTHER = "Something else"


def slug(label: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", label.lower())).strip("-")


def addon_tools(inventory: str) -> list[str]:
    """The first cell of every row of the Tools table, backticks and emphasis stripped, duplicates dropped."""
    section = re.search(r"^## Tools\s*$(.*?)(?=^## |\Z)", inventory, flags=re.M | re.S)
    names: list[str] = []
    for line in (section.group(1) if section else "").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if not line.startswith("|") or not cells[0] or cells[0] == "Tool" or set(cells[0]) <= set("-: "):
            continue
        name = cells[0].replace("`", "").replace("*", "").strip()
        if name not in names:
            names.append(name)
    return names


def choices(labels: list[str]) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for label in labels:
        key = slug(label)
        if key and key not in seen:
            seen.add(key)
            out.append({"slug": key, "label": label})
    return out


def build(inventory: str) -> dict:
    return {
        "groups": [
            {"area": "addon", "label": "Addon (in game)", "tools": choices(addon_tools(inventory))},
            {"area": "site", "label": "everloot.app", "tools": choices(SITE)},
            {"area": "desktop", "label": "Desktop App", "tools": choices(DESKTOP)},
            {"area": "data", "label": "Data", "tools": choices(DATA)},
        ],
        "other": {"slug": slug(OTHER), "label": OTHER},
    }


def render(data: dict) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str]) -> int:
    text = render(build(INVENTORY.read_text(encoding="utf-8")))
    if "--check" in argv:
        current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else ""
        if current != text:
            print(f"{OUTPUT.relative_to(ROOT)} is out of date; run python scripts/report-tools.py", file=sys.stderr)
            return 1
        print("report-tools.json is current")
        return 0
    OUTPUT.write_text(text, encoding="utf-8", newline="\n")
    groups = build(INVENTORY.read_text(encoding="utf-8"))["groups"]
    print(f"{OUTPUT.relative_to(ROOT)}: " + ", ".join(f"{g['area']} {len(g['tools'])}" for g in groups))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
