"""Build addon/modules/gather_zones.lua from the site's two public gathering pages, saved as files.

Usage: python scripts/build-gather-zones.py <mining.html> <herbalism.html> [--check]

The pages are https://everloot.app/tools/professions/mining/gathering and
https://everloot.app/tools/professions/herbalism/gathering, saved by hand; this script downloads nothing.
They already hold only what three installs agree on, so the file repeats what the site publishes and adds nothing to it.

What the addon gets, for each zone the pages show: the zone's map id, ore or herb, how many installs agree, the lowest
gathering skill seen there when the page gives one, the kinds of node, and the ores or herbs that came out of them.
Never a position: not where a node stands, and not how many spots the page counted.
- Only the ores and herbs listed below are kept. Stones, gems and other finds from a vein are left out.
- A zone whose ores or herbs the page does not know yet has an empty list. It is never filled in from anywhere else.
The script stops without writing when a page does not read as expected: another number of zones than the page counts,
a zone below three installs, a zone twice, or no date.
--check exits 1 when the checked-in file differs from what the two pages give.
"""
import re
import sys
from html import unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "addon" / "modules" / "gather_zones.lua"
MIN_INSTALLS = 3
# The ores that have a name in web/src/data/game-data: copper, tin, iron, silver, gold, mithril, truesilver, thorium,
# dark iron, elementium, pyrite.
ORES = {2770, 2771, 2772, 2775, 2776, 3858, 7911, 10620, 11370, 18562, 249391}
# Class 7, subclass 9 (herbs) of web/src/data/game-data/item-categories.json, build 1.60.1.71619.
HERBS = {
    765, 785, 2447, 2449, 2450, 2452, 2453, 3355, 3356, 3357, 3358, 3369, 3818, 3819, 3820, 3821, 4625, 8153, 8831, 8836,
    8838, 8839, 8845, 8846, 13463, 13464, 13465, 13466, 13467, 13468, 19726, 19727, 234012, 248821, 248822, 248823, 249274,
    249399, 249424, 251647, 251650, 268415, 268416, 268417, 268418,
}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def fail(message: str):
    raise SystemExit(f"gather zones: {message}; nothing written")


def read_page(html: str, kind: str) -> tuple[list[dict], str]:
    """The zones of one gathering page and the day of its data (YYYY-MM-DD)."""
    text = unescape(re.sub(r"<!--.*?-->", "", html, flags=re.S))
    counted = re.search(rf">(\d+) {kind} zones?<", text)
    day = re.search(r"Data as of ([A-Z][a-z]{2}) (\d{1,2}), (\d{4})", text)
    if not counted or not day or day[1] not in MONTHS:
        fail(f"the {kind} page has no zone count or no date")
    date = f"{day[3]}-{MONTHS.index(day[1]) + 1:02d}-{int(day[2]):02d}"
    allowed = ORES if kind == "ore" else HERBS
    starts = list(re.finditer(r'<li id="gather-zone-(\d+)" data-zone="(\d+)"', text))
    zones = []
    for i, start in enumerate(starts):
        end = starts[i + 1].start() if i + 1 < len(starts) else text.find("</section>", start.end())
        part = text[start.end():end]
        installs = re.search(r"(\d+) installs? agree", part)
        link = re.search(r'href="/database/zones/(\d+)-', part)
        if end < 0 or not installs or not link or not start[1] == start[2] == link[1]:
            fail(f"{kind} zone {start[2]} does not read as expected")
        if int(installs[1]) < MIN_INSTALLS:
            fail(f"{kind} zone {start[2]} has fewer than {MIN_INSTALLS} installs")
        skill = re.search(r"Lowest observed skill (\d+)", part)
        zones.append({
            "map": int(start[2]), "kind": kind, "installs": int(installs[1]), "skill": int(skill[1]) if skill else None,
            "nodes": sorted({int(n) for n in re.findall(r'href="/database/objects/(\d+)"', part)}),
            "items": sorted({int(n) for n in re.findall(r'href="/database/items/(\d+)"', part)} & allowed),
        })
    if len(zones) != int(counted[1]):
        fail(f"the {kind} page counts {counted[1]} zones and shows {len(zones)}")
    if len({z["map"] for z in zones}) != len(zones):
        fail(f"the {kind} page shows a zone twice")
    return sorted(zones, key=lambda z: z["map"]), date


def ids(numbers) -> str:
    return "{ " + ", ".join(str(n) for n in sorted(numbers)) + " }" if numbers else "{}"


def wrapped(name: str, numbers) -> list[str]:
    lines, line = [f"  {name} = {{"], "   "
    for number in sorted(numbers):
        if len(line) + len(str(number)) > 110:
            lines.append(line)
            line = "   "
        line += f" {number},"
    return lines + [line, "  },"]


def build(mining: str, herbalism: str) -> str:
    ore, ore_day = read_page(mining, "ore")
    herb, herb_day = read_page(herbalism, "herb")
    lines = [
        "-- Zones where three or more installs found ore or herbs, from Everloot's public gathering pages. Generated: do",
        "-- not edit. Regenerate with: python scripts/build-gather-zones.py <mining.html> <herbalism.html>",
        "-- Data from Everloot (https://everloot.app), CC BY-SA 4.0. Zones only: no position is in this file.",
        "-- map: the zone's map id. installs: how many agree. skill: the lowest gathering skill seen there, not a",
        "-- requirement; missing when unknown. nodes: kinds of node. items: the ores or herbs that came out of them; an",
        "-- empty list means not known yet. ores, herbs: the items the suggested farms may name.",
        "local E = Everloot",
        "E.GATHER_ZONES = {",
        f'  asOf = "{min(ore_day, herb_day)}",',
        f"  minInstalls = {MIN_INSTALLS},",
        "  zones = {",
    ]
    for z in ore + herb:
        skill = f" skill = {z['skill']}," if z["skill"] is not None else ""
        lines.append(f'    {{ map = {z["map"]}, kind = "{z["kind"]}", installs = {z["installs"]},{skill} '
                     f'nodes = {ids(z["nodes"])}, items = {ids(z["items"])} }},')
    return "\n".join(lines + ["  },"] + wrapped("ores", ORES) + wrapped("herbs", HERBS) + ["}"]) + "\n"


def main(argv: list[str]) -> None:
    files = [a for a in argv if a != "--check"]
    if len(files) != 2:
        raise SystemExit(__doc__)
    text = build(*(Path(f).read_text(encoding="utf-8") for f in files))
    if "--check" in argv:
        if OUT.read_text(encoding="utf-8") != text:
            raise SystemExit("addon/modules/gather_zones.lua differs from what these pages give")
        print("gather zones are current")
        return
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"wrote {OUT.relative_to(ROOT).as_posix()}")


if __name__ == "__main__":
    main(sys.argv[1:])
