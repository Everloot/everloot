"""Compile the shared attunement catalog into the addon TOC's Lua module."""

import json
from pathlib import Path


def lua(value, indent=0):
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return repr(value)
    if isinstance(value, list):
        entries = [lua(entry, indent + 1) for entry in value]
    elif isinstance(value, dict):
        entries = [f"[{lua(key)}] = {lua(entry, indent + 1)}" for key, entry in value.items()]
    else:
        raise ValueError(f"Unsupported catalog value: {value!r}")

    if not entries:
        return "{}"
    inline = "{ " + ", ".join(entries) + " }"
    if "\n" not in inline and len(inline) <= 240:
        return inline
    padding = "  " * (indent + 1)
    body = "".join(f"{padding}{entry},\n" for entry in entries)
    return "{\n" + body + "  " * indent + "}"


def main():
    addon = Path(__file__).resolve().parents[1] / "addon"
    catalog = json.loads((addon / "data/attunements.json").read_text(encoding="utf-8"))
    generated = (
        "-- Generated from addon/data/attunements.json by scripts/generate-attunement-data.py.\n"
        "local E = Everloot\n"
        f"E.AttunementData = {lua(catalog)}\n"
    )
    (addon / "modules/attunement_data.lua").write_text(generated, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
