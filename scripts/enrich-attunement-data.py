"""Fill addon/data/attunements.json from the pfQuest 1.12 database (github.com/shagu/pfQuest, the Classic baseline
the knowledge base imports in kb/src/importers/pfquest.ts) and the site's own zone table
(web/src/data/game-data/map.json): each step's minimum and quest level, its giver's name, zone, coordinates and
UiMap id, and the class chains listed in CHAINS, whose steps are built from the same data. A quest the database
does not hold keeps what it has and is reported. Run: python scripts/enrich-attunement-data.py <pfQuest/db>,
then scripts/attunement-catalog-format.py and scripts/generate-attunement-data.py.

The database is read as data only (regular expressions over its literal tables); nothing in it runs."""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "addon/data/attunements.json"
MAP = ROOT / "web/src/data/game-data/map.json"
PFQUEST_SOURCE = "https://github.com/shagu/pfQuest (1.12 database: quest levels, givers, spawns)"
# The catalog writes some zones the short way the game shows them in quest text.
ALIASES = {"Stormwind": "Stormwind City"}
# Phases of the class chains' steps that happen inside an instance, by quest id.
INSIDE = {7631, 7644, 7647, 7666}
CLASS_TOKEN = {2: "PALADIN", 4: "HUNTER", 16: "PRIEST", 128: "MAGE", 256: "WARLOCK"}

# The class chains: structure by hand (which quests, in what order, what joins what), every fact from the data.
# `anyOf`/`allOf` name earlier steps; "unverified" marks a join the database does not record as a prerequisite.
CHAINS = [
    {"id": "warlock-felsteed", "name": "Felsteed (Warlock)", "unlocks": "The Felsteed mount, from Strahad Farsan in Ratchet",
     "faction": "Both", "finish": [4490],
     "steps": [{"id": 3631}, {"id": 4487}, {"id": 4488}, {"id": 4489}, {"id": 4490, "anyOf": [3631, 4487, 4488, 4489]}]},
    {"id": "warlock-dreadsteed", "name": "Dreadsteed (Warlock)", "unlocks": "The Dreadsteed mount, summoned in Dire Maul",
     "faction": "Both", "finish": [7631],
     "steps": [{"id": 7562}, {"id": 7563}, {"id": 7564}, {"id": 7626}, {"id": 7627}, {"id": 7628}, {"id": 7630},
               {"id": 7623}, {"id": 7624}, {"id": 7625}, {"id": 7629}, {"id": 7631}]},
    {"id": "paladin-charger", "name": "Charger (Paladin)", "unlocks": "The Charger mount, from Scholomance",
     "faction": "Alliance", "finish": [7666],
     "steps": [{"id": 7638}, {"id": 7670},
               {"id": 7637, "anyOf": [7638, 7670], "unverified": True}, {"id": 7639}, {"id": 7640},
               {"id": 7641, "anyOf": [7638, 7670], "unverified": True}, {"id": 7642}, {"id": 7648},
               {"id": 7643, "anyOf": [7638, 7670], "unverified": True}, {"id": 7644}, {"id": 7645}, {"id": 7646},
               {"id": 7647}, {"id": 7666}]},
    {"id": "hunter-rhokdelar", "name": "Rhok’delar (Hunter)", "unlocks": "Rhok’delar and Lok’delar, from the Ancients of Felwood",
     "faction": "Both", "finish": [7634, 7635, 7636],
     "steps": [{"id": 7632}, {"id": 7633}, {"id": 7634}, {"id": 7635}, {"id": 7636}]},
    {"id": "priest-benediction", "name": "Benediction (Priest)", "unlocks": "Benediction and Anathema, from Eris Havenfire",
     "faction": "Both", "finish": [7622], "steps": [{"id": 7621}, {"id": 7622}]},
    {"id": "mage-wand", "name": "Mage’s Wand (Mage)", "unlocks": "Tabetha’s wand, from her farm in Dustwallow Marsh",
     "faction": "Both", "finish": [1952],
     "steps": [{"id": 1947}, {"id": 1948}, {"id": 1949}, {"id": 1950}, {"id": 1951}, {"id": 1952}]},
]


def blocks(path):
    text = path.read_text(encoding="utf-8")
    return {int(m.group(1)): m.group(2) for m in re.finditer(r"\n  \[(\d+)\] = \{(.*?)\n  \},", text, re.S)}


def names(path):
    text = path.read_text(encoding="utf-8")
    return {int(m.group(1)): m.group(2).replace("\\'", "’").replace('\\"', '"')
            for m in re.finditer(r'\n  \[(\d+)\] = "((?:[^"\\]|\\.)*)"', text)}


def num(entry, key):
    m = re.search(r'\["%s"\] = (\d+)' % key, entry)
    return int(m.group(1)) if m else None


def ids(entry, key):
    m = re.search(r'\["%s"\] = \{([^}]*)\}' % key, entry)
    return [int(x) for x in re.findall(r"\d+", m.group(1))] if m else []


def sub(entry, key):
    m = re.search(r'\["%s"\] = \{(.*?)\n    \},' % key, entry, re.S)
    return m.group(1) if m else ""


class Data:
    def __init__(self, db):
        db = Path(db)
        self.quests = blocks(db / "quests.lua")
        titles = blocks(db / "enUS/quests.lua")
        self.titles = {}
        for qid, entry in titles.items():
            m = re.search(r'\["T"\] = "((?:[^"\\]|\\.)*)"', entry)
            if m:
                self.titles[qid] = m.group(1).replace("\\'", "’").replace('\\"', '"')
        self.units = blocks(db / "units.lua")
        self.unit_names = names(db / "enUS/units.lua")
        self.item_names = names(db / "enUS/items.lua")
        self.items = blocks(db / "items.lua")
        self.zones = names(db / "enUS/zones.lua")
        map_data = json.loads(MAP.read_text(encoding="utf-8"))
        self.map_ids = {z["name"]: z["uiMapId"] for z in map_data["zones"]}

    def spawn(self, unit_id):
        """The unit's first recorded spawn: (x, y, zone name), or None."""
        m = re.search(r'\["coords"\] = \{(.*?)\n    \},', self.units.get(unit_id, ""), re.S)
        if not m:
            return None
        c = re.search(r"\{ ([\d.]+), ([\d.]+), (\d+)", m.group(1))
        if not c:
            return None
        return float(c.group(1)), float(c.group(2)), self.zones.get(int(c.group(3)))

    def giver(self, qid):
        """(unit id, name, spawn) for the quest's first giver unit, else its first turn-in unit."""
        entry = self.quests.get(qid, "")
        for key in ("start", "end"):
            for uid in ids(sub(entry, key), "U"):
                return uid, self.unit_names.get(uid), self.spawn(uid)
        return None

    def ender(self, qid):
        entry = self.quests.get(qid, "")
        for uid in ids(sub(entry, "end"), "U"):
            return uid, self.unit_names.get(uid), self.spawn(uid)
        return None

    def start_item(self, qid):
        for iid in ids(sub(self.quests.get(qid, ""), "start"), "I"):
            return iid, self.item_names.get(iid)
        return None

    def objectives(self, qid):
        s = sub(self.quests.get(qid, ""), "obj")
        units = [self.unit_names.get(u) for u in ids(s, "U")]
        items = []
        for iid in ids(s, "I"):
            m = re.search(r'\["U"\] = \{([^}]*)\}', self.items.get(iid, ""))
            droppers = [self.unit_names.get(int(x)) for x in re.findall(r"\[(\d+)\] = [\d.]+", m.group(1))][:4] if m else []
            items.append((self.item_names.get(iid), [d for d in droppers if d]))
        return [u for u in units if u], items


def place(data, step, giver, force=False):
    """Zone, coordinates, UiMap id and giver name onto a step when the giver's zone is the step's (or the step has
    none). Returns what it set."""
    if not giver:
        return []
    _, name, spawn = giver
    out = []
    if name and "npc" not in step:
        step["npc"] = name
        out.append("npc")
    if not spawn:
        return out
    x, y, zone = spawn
    location = ALIASES.get(step.get("location"), step.get("location"))
    if location is None:
        step["location"] = zone
        location = zone
        out.append("location")
    if zone == location or force:
        if "coords" not in step:
            step["coords"] = [x, y]
            out.append("coords")
        if "mapId" not in step and zone in data.map_ids:
            step["mapId"] = data.map_ids[zone]
            out.append("mapId")
    return out


def enrich_step(data, step, report):
    qid = step["id"]
    entry = data.quests.get(qid)
    if entry is None:
        report["missing"].append(qid)
        return
    filled = []
    if "minLevel" not in step and num(entry, "min"):
        step["minLevel"] = num(entry, "min")
        filled.append("minLevel")
    if "questLevel" not in step and num(entry, "lvl"):
        step["questLevel"] = num(entry, "lvl")
        filled.append("questLevel")
    filled += place(data, step, data.giver(qid))
    if "location" not in step:
        # A giver the database places nowhere (an item, a spirit inside an instance): the turn-in's place instead.
        filled += place(data, step, data.ender(qid))
    units, items = data.objectives(qid)
    text = step.get("instruction", "")
    told = [n for n in units + [n for n, _ in items] if n and n not in text]
    if told:
        extra = ""
        if units and any(u not in text for u in units):
            extra += " Kill: " + ", ".join(units) + "."
        if items and any(n not in text for n, _ in items):
            extra += " Collect: " + ", ".join(n + (f" ({', '.join(d)})" if d else "") for n, d in items) + "."
        step["instruction"] = (text + extra).strip()
        filled.append("objectives")
    if filled:
        report["filled"][qid] = filled


def build_step(data, spec, chain_ids, report):
    qid = spec["id"]
    entry = data.quests.get(qid)
    if entry is None:
        report["missing"].append(qid)
        return None
    step = {"id": qid, "name": data.titles.get(qid, f"Quest {qid}"), "phase": "inside" if qid in INSIDE else "before"}
    if num(entry, "min"):
        step["minLevel"] = num(entry, "min")
    if num(entry, "lvl"):
        step["questLevel"] = num(entry, "lvl")
    giver, ender, item = data.giver(qid), data.ender(qid), data.start_item(qid)
    starts_with_item = item is not None and not ids(sub(entry, "start"), "U")
    place(data, step, giver, force=True)
    if "location" not in step:
        place(data, step, ender, force=True)
    units, items = data.objectives(qid)
    # What to do, from the givers and the objectives.
    if starts_with_item:
        text = f"Starts from the item {item[1]}."
        if ender and ender[1]:
            text += f" Turn in to {ender[1]}" + (f" in {ender[2][2]}." if ender[2] and ender[2][2] else ".")
        action = "deliver"
    elif giver and ender and giver[0] == ender[0]:
        text = f"Pick up and turn in with {giver[1]}" + (f" in {giver[2][2]}." if giver[2] and giver[2][2] else ".")
        action = "talk"
    elif giver and ender:
        text = f"Pick up from {giver[1]}" + (f" in {giver[2][2]}" if giver[2] and giver[2][2] else "")
        text += f"; turn in to {ender[1]}" + (f" in {ender[2][2]}." if ender[2] and ender[2][2] else ".")
        action = "deliver"
    else:
        text, action = "", "talk"
    if units:
        text += " Kill: " + ", ".join(units) + "."
        action = "kill"
    if items:
        text += " Collect: " + ", ".join(n + (f" ({', '.join(d)})" if d else "") for n, d in items) + "."
        action = "collect"
    step["action"] = action
    step["instruction"] = text.strip()
    pre = [p for p in ids(entry, "pre") if p in chain_ids]
    if spec.get("allOf"):
        step["allOf"] = spec["allOf"]
    elif pre:
        step["allOf"] = pre
    if spec.get("anyOf"):
        step["anyOf"] = spec["anyOf"]
    if spec.get("unverified"):
        step["prerequisitesUnverified"] = True
    return step


def build_chain(data, spec, report):
    chain_ids = {s["id"] for s in spec["steps"]}
    steps = [build_step(data, s, chain_ids, report) for s in spec["steps"]]
    steps = [s for s in steps if s]
    if not steps:
        return None
    masks = {num(data.quests[s["id"]], "class") for s in steps}
    masks.discard(None)
    token = CLASS_TOKEN.get(next(iter(masks))) if len(masks) == 1 else None
    if token is None:
        report["no_class"].append(spec["id"])
        return None
    start = {"class": token, "minLevel": min(s["minLevel"] for s in steps if "minLevel" in s)}
    return {
        "id": spec["id"], "name": spec["name"], "kind": "class", "unlocks": spec["unlocks"], "start": start,
        "sources": [PFQUEST_SOURCE] + [f"https://everloot.app/database/quests/{s['id']}" for s in steps],
        "routes": [{"faction": spec["faction"], "finish": spec["finish"], "steps": steps}],
    }


def main(db):
    data = Data(db)
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    report = {"filled": {}, "missing": [], "no_class": []}
    for chain in catalog:
        if chain.get("kind") == "class":
            continue
        for route in chain["routes"]:
            for step in route["steps"]:
                enrich_step(data, step, report)
        if chain["routes"] and PFQUEST_SOURCE not in chain["sources"]:
            chain["sources"].append(PFQUEST_SOURCE)
    by_id = {c["id"]: i for i, c in enumerate(catalog)}
    for spec in CHAINS:
        chain = build_chain(data, spec, report)
        if chain is None:
            continue
        if spec["id"] in by_id:
            catalog[by_id[spec["id"]]] = chain
        else:
            catalog.append(chain)
    CATALOG.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    total = sum(len(r["steps"]) for c in catalog for r in c["routes"])
    with_level = sum(1 for c in catalog for r in c["routes"] for s in r["steps"] if "minLevel" in s)
    with_zone = sum(1 for c in catalog for r in c["routes"] for s in r["steps"] if "location" in s)
    with_coords = sum(1 for c in catalog for r in c["routes"] for s in r["steps"] if "coords" in s)
    print(f"steps {total}: minLevel {with_level}, location {with_zone}, coords {with_coords}")
    print("filled:", {k: v for k, v in report["filled"].items()})
    print("not in the database:", sorted(set(report["missing"])))
    print("chains without one class:", report["no_class"])


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: enrich-attunement-data.py <pfQuest/db directory>")
    main(sys.argv[1])
