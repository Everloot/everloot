"""Write addon/data/attunements.json in its house style: one chain per block, one step per line unless the step
is too long for one line, then its keys one per line. Run after editing the catalog by script; the generator
(scripts/generate-attunement-data.py) then rebuilds the Lua module from it."""

import json
import sys
from pathlib import Path

INLINE = 240
STEP_KEYS = ["id", "name", "phase", "action", "minLevel", "questLevel", "location", "coords", "mapId", "npc",
             "instruction", "allOf", "anyOf", "prerequisitesUnverified"]
CHAIN_KEYS = ["id", "name", "kind", "instanceId", "opensAt", "noAttunement", "entryItem", "unlocks", "start", "sources", "routes"]
ROUTE_KEYS = ["faction", "start", "finish", "steps"]


def ordered(value, keys):
    out = {k: value[k] for k in keys if k in value}
    for k in value:
        if k not in out:
            out[k] = value[k]
    return out


def inline(value):
    return json.dumps(value, ensure_ascii=False, separators=(", ", ": "))


def step_text(step, pad):
    step = ordered(step, STEP_KEYS)
    one = inline(step)
    if len(one) + pad <= INLINE:
        return " " * pad + one
    lines = [" " * pad + "{"]
    items = list(step.items())
    for i, (k, v) in enumerate(items):
        lines.append(" " * (pad + 2) + json.dumps(k) + ": " + inline(v) + ("," if i < len(items) - 1 else ""))
    lines.append(" " * pad + "}")
    return "\n".join(lines)


def route_text(route, pad):
    route = ordered(route, ROUTE_KEYS)
    lines = [" " * pad + "{"]
    items = list(route.items())
    for i, (k, v) in enumerate(items):
        tail = "," if i < len(items) - 1 else ""
        if k == "steps":
            if not v:
                lines.append(" " * (pad + 2) + '"steps": []' + tail)
                continue
            lines.append(" " * (pad + 2) + '"steps": [')
            for j, step in enumerate(v):
                lines.append(step_text(step, pad + 4) + ("," if j < len(v) - 1 else ""))
            lines.append(" " * (pad + 2) + "]" + tail)
        else:
            lines.append(" " * (pad + 2) + json.dumps(k) + ": " + inline(v) + tail)
    lines.append(" " * pad + "}")
    return "\n".join(lines)


def chain_text(chain, pad):
    chain = ordered(chain, CHAIN_KEYS)
    lines = [" " * pad + "{"]
    items = list(chain.items())
    for i, (k, v) in enumerate(items):
        tail = "," if i < len(items) - 1 else ""
        if k == "sources":
            lines.append(" " * (pad + 2) + '"sources": [')
            for j, s in enumerate(v):
                lines.append(" " * (pad + 4) + json.dumps(s, ensure_ascii=False) + ("," if j < len(v) - 1 else ""))
            lines.append(" " * (pad + 2) + "]" + tail)
        elif k == "routes":
            if not v:
                lines.append(" " * (pad + 2) + '"routes": []' + tail)
                continue
            lines.append(" " * (pad + 2) + '"routes": [')
            for j, route in enumerate(v):
                lines.append(route_text(route, pad + 4) + ("," if j < len(v) - 1 else ""))
            lines.append(" " * (pad + 2) + "]" + tail)
        else:
            lines.append(" " * (pad + 2) + json.dumps(k) + ": " + inline(v) + tail)
    lines.append(" " * pad + "}")
    return "\n".join(lines)


def render(catalog):
    body = ",\n".join(chain_text(chain, 2) for chain in catalog)
    return "[\n" + body + "\n]\n"


def main(path):
    path = Path(path)
    catalog = json.loads(path.read_text(encoding="utf-8"))
    text = render(catalog)
    assert json.loads(text) == catalog
    path.write_text(text, encoding="utf-8", newline="\n")
    print("formatted", path, len(catalog), "chains")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "addon/data/attunements.json")
