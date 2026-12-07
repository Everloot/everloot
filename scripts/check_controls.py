"""Fail when a /everloot command (or a slash command such as /ask) has no visible control registered in O.CONTROLS
(addon/modules/options.lua), or when a registered control cannot be found: a settings row with that command, a
button in O.ACTIONS, or the named module file without the control's text. Players click and see instead of typing
commands; this keeps a new command from shipping without a button. Run from the repository root:
python scripts/check_controls.py"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
from check_curseforge_listing import CORE, OPTIONS, SLASH_FILES, SPELLED, commands, slash_commands  # noqa: E402

MODULES = "addon/modules"


def region(text: str, start: str, end: str) -> str:
    """The text from `start` to the next `end`; empty when the file has no such block (then nothing is registered)."""
    i = text.find(start)
    if i < 0:
        return ""
    j = text.find(end, i)
    return text[i:j if j >= 0 else len(text)]


def entries(options: str) -> list[dict]:
    """The O.CONTROLS rows: command, page, control, and which kind of proof each one offers."""
    block = region(options, "O.CONTROLS = {", "\n}\n")
    out = []
    for m in re.finditer(r'\{\s*command = "(\w+)"(.*?)\},?[ \t]*(?:\n|$)', block, re.S):
        body = m.group(2)
        e = {"command": m.group(1), "switch": "switch = true" in body, "action": "action = true" in body}
        for key in ("module", "match", "page", "control"):
            v = re.search(rf'\b{key} = "([^"]*)"', body)
            if v:
                e[key] = v.group(1)
        out.append(e)
    return out


def row_commands(options: str) -> set[str]:
    return set(re.findall(r'command = "(\w+)"', region(options, "O.ROWS = {", "O.GROUPS = {")))


def action_names(options: str) -> set[str]:
    return set(re.findall(r'action = "(\w+)"', region(options, "O.ACTIONS = {", "O.CONTROLS = {")))


def problems(core: str, slash_text: str, options: str, read_module) -> list[str]:
    out = []
    found = entries(options)
    have = {e["command"] for e in found}
    rows, actions = row_commands(options), action_names(options)
    wanted = set(commands(core))
    for slash in sorted(slash_commands(slash_text) - {"/everloot"}):
        word = next((k for k, v in SPELLED.items() if v == slash), None)
        if word is None:
            out.append(f"{slash} is a slash command with no /everloot word in SPELLED, so no control can be registered for it")
        else:
            wanted.add(word)
    for command in sorted(wanted - have):
        out.append(f"{OPTIONS}: /everloot {command} has no visible control in O.CONTROLS")
    for e in found:
        c = e["command"]
        if not e.get("page") or not e.get("control"):
            out.append(f"{OPTIONS}: the control for /everloot {c} needs a page and a control name")
        if e["switch"] and c not in rows:
            out.append(f'{OPTIONS}: /everloot {c} claims a switch but no settings row has command = "{c}"')
        if e["action"] and c not in actions:
            out.append(f'{OPTIONS}: /everloot {c} claims a button but O.ACTIONS has no action = "{c}"')
        if e.get("module"):
            text = read_module(e["module"])
            if text is None:
                out.append(f"{OPTIONS}: /everloot {c} names {e['module']}, which does not exist")
            elif not e.get("match") or e["match"] not in text:
                out.append(f"{MODULES}/{e['module']}: the control for /everloot {c} ({e.get('match')!r}) is not in the file")
        if not (e["switch"] or e["action"] or e.get("module")):
            out.append(f"{OPTIONS}: the control for /everloot {c} is neither a switch, a button nor a module's control")
    return out


def read(path: str) -> str:
    with open(path, encoding="utf-8") as f:
        return f.read()


def main() -> int:
    def read_module(name: str):
        path = os.path.join(MODULES, name)
        return read(path) if os.path.exists(path) else None
    slash_text = "\n".join(read(p) for p in SLASH_FILES)
    found = problems(read(CORE), slash_text, read(OPTIONS), read_module)
    for line in found:
        print(line)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
