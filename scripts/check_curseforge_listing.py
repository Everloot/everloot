"""Fail when an addon tool is missing from the CurseForge listing or from docs/ADDON_FEATURES.md: a /everloot command
registered in addon/core.lua, a slash command, or a switch in the settings page (addon/modules/options.lua). Every
command and switch must be named in the inventory, every command a player uses must be named in the listing, and every
tool in the inventory's table must appear in the listing. Run from the repository root:
python scripts/check_curseforge_listing.py"""
import html
import re
import sys

CORE = "addon/core.lua"
OPTIONS = "addon/modules/options.lua"
SLASH_FILES = ["addon/core.lua", "addon/modules/ask.lua"]
LISTING = "docs/media/curseforge/description.html"
INVENTORY = "docs/ADDON_FEATURES.md"

# Commands the listing leaves out on purpose. docs/ADDON_FEATURES.md names each one under "Not shown on the listing".
NOT_LISTED = {
    "status": "row counts of the saved file, a support aid",
    "selftest": "a talent API check for new client builds, for development",
    "talents": "prints the talent read the self-test uses, for debugging plans",
    "settings": "another spelling of /everloot options",
    "config": "another spelling of /everloot options",
    "pulls": "the pulls module loads only when E.RUN_RECORDS is true, and released builds set it false",
}
# Switches the settings page shows only in builds that never ship (the same E.RUN_RECORDS gate as above).
UNRELEASED_SWITCHES = {"Boss pulls"}
# A /everloot word that players type in its own slash command instead.
SPELLED = {"ask": "/ask"}

COMMAND_PATTERNS = [
    re.compile(r'msg\s*==\s*"([a-z]+)'),                          # msg == "window", msg == "census on"
    re.compile(r'msg:match\("\^([a-z]+)%f'),                      # msg:match("^gph%f[%s%z]...")
    re.compile(r'msg:lower\(\):match\("\^%s\*([a-z]+)%f'),       # msg:lower():match("^%s*plan%f[%s%z]")
    re.compile(r'msg:match\("\^%s\*((?:\[[A-Za-z]{2}\])+)%[sf]'),  # msg:match("^%s*[Aa][Ss][Kk]%s+(.+)$"), "^%s*[Rr]...%f[%s%z]"
]


def commands(core: str) -> set[str]:
    found = set()
    for pattern in COMMAND_PATTERNS:
        for word in pattern.findall(core):
            found.add(re.sub(r"\[(\w)\w\]", r"\1", word).lower())
    return found


def slash_commands(text: str) -> set[str]:
    return set(re.findall(r'SLASH_\w+?\d+\s*=\s*"(/[a-z]+)"', text))


def switches(options: str) -> set[str]:
    # A settings row is a table with a group; the setup question's answers have none.
    return {m.group(1) for m in re.finditer(r'\{\s*key\s*=\s*"\w+",\s*group\s*=(?:(?!\{\s*key\s*=)[\s\S])*?\blabel\s*=\s*"([^"]+)"', options)}


def plain(listing: str) -> str:
    text = re.sub(r"<!--.*?-->", " ", listing, flags=re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(text)).lower()


def tool_names(inventory: str) -> list[str]:
    section = re.search(r"^## Tools\s*$(.*?)(?=^## |\Z)", inventory, flags=re.M | re.S)
    names = []
    for line in (section.group(1) if section else "").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if not line.startswith("|") or not cells[0] or cells[0] == "Tool" or set(cells[0]) <= set("-: "):
            continue
        names.append(cells[0].replace("`", "").replace("*", "").strip())
    return names


def named(text: str, command: str) -> bool:
    """Whether /everloot <command> (or its own slash spelling) appears as a whole word in lowercased text."""
    spellings = ["/everloot " + command] + ([SPELLED[command]] if command in SPELLED else [])
    return any(re.search(re.escape(s) + r"(?![a-z])", text) for s in spellings)


def problems(core: str, slash_text: str, options: str, listing: str, inventory: str) -> list[str]:
    listing_text, inventory_text = plain(listing), inventory.lower()
    out = []
    for command in sorted(commands(core)):
        if not named(inventory_text, command):
            out.append(f"{INVENTORY}: /everloot {command} is registered in {CORE} but not in the inventory")
        if command not in NOT_LISTED and not named(listing_text, command):
            out.append(f"{LISTING}: /everloot {command} is registered in {CORE} but not in the listing")
    for slash in sorted(slash_commands(slash_text) - {"/everloot"}):
        if not re.search(re.escape(slash) + r"(?![a-z])", inventory_text):
            out.append(f"{INVENTORY}: {slash} is a slash command but not in the inventory")
        if not re.search(re.escape(slash) + r"(?![a-z])", listing_text):
            out.append(f"{LISTING}: {slash} is a slash command but not in the listing")
    for label in sorted(switches(options) - UNRELEASED_SWITCHES):
        if f'"{label.lower()}"' not in inventory_text:
            out.append(f'{INVENTORY}: the settings switch "{label}" in {OPTIONS} is not in the inventory')
    for name in tool_names(inventory):
        if name.lower() not in listing_text:
            out.append(f"{LISTING}: the inventory's tool \"{name}\" is not in the listing")
    return out


def read(path: str) -> str:
    with open(path, encoding="utf-8") as f:
        return f.read()


def main() -> int:
    slash_text = "\n".join(read(p) for p in SLASH_FILES)
    found = problems(read(CORE), slash_text, read(OPTIONS), read(LISTING), read(INVENTORY))
    for line in found:
        print(line)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
