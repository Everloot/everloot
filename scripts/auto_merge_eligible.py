"""Decide whether a pull request may be auto-merged: every changed file is low risk (docs, tests, copy edits, or the
ecosystem data file on its rolling pull request) and nothing is deleted or renamed. The blocklist wins over the
allowlist. Used by .github/workflows/auto-merge.yml, which reads the file list from the API and never checks out the
pull request's code.

Run: python scripts/auto_merge_eligible.py FILES_JSON HEAD_REF
  FILES_JSON is the GitHub "list pull request files" response (one array, or several from --paginate --slurp).
  Prints a JSON object {"eligible": bool, "blocked": [{"file", "reason"}]}."""
import json
import re
import sys

ECOSYSTEM_BRANCH = "data/ecosystem"
ECOSYSTEM_FILE = "kb/changes/ecosystem.json"

TESTS = [
    "web/src/**/*.test.ts",
    "web/src/**/*.test.tsx",
    "kb/test/**",
    "addon/tests/**",
    "desktop/test/**",
    "companion/test/**",
    "supabase/tests/**",
]
DOCS = ["docs/**/*.md", "README.md", "ROADMAP.md", "CONTRIBUTING.md", "*/README.md"]
# Copy may be edited here, never added: a new guide or wiki page is publishing.
COPY = ["kb/guides/**/*.md", "kb/wiki/**/*.md"]

# Each entry: (pattern, patterns it does not cover). Checked before the allowlist.
BLOCK = [
    (".github/**", []),
    ("**/AGENTS.md", []),
    ("**/CHANGELOG.md", []),
    ("SECURITY.md", []),
    ("LICENSE", []),
    ("LICENSE.*", []),
    ("TRADEMARKS.md", []),
    ("THIRD_PARTY.md", []),
    ("addon/**", ["addon/tests/**"]),
    ("web/**", ["web/src/**/*.test.ts", "web/src/**/*.test.tsx"]),
    ("supabase/**", ["supabase/tests/**"]),
    ("kb/news/**", []),
    ("kb/src/**", []),
    ("scripts/**", []),
    ("packages/**", []),
    ("**/package.json", []),
    ("**/package-lock.json", []),
    ("**/npm-shrinkwrap.json", []),
    ("**/yarn.lock", []),
    ("**/pnpm-lock.yaml", []),
    ("**/bun.lock", []),
    ("**/bun.lockb", []),
    ("**/*.lock", []),
    ("**/*.toml", []),
    ("**/*.yaml", []),
    ("**/*.yml", []),
    ("**/server.json", []),
    ("**/.env*", []),
]


def _regex(glob: str) -> re.Pattern[str]:
    """`**/` is any number of folders (none included), `**` anything, `*` anything inside one folder."""
    out, i = "", 0
    while i < len(glob):
        if glob.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif glob.startswith("**", i):
            out, i = out + ".*", i + 2
        elif glob[i] == "*":
            out, i = out + "[^/]*", i + 1
        elif glob[i] == "?":
            out, i = out + "[^/]", i + 1
        else:
            out, i = out + re.escape(glob[i]), i + 1
    return re.compile(out + r"\Z")


def matches(path: str, globs: list[str]) -> bool:
    return any(_regex(g).match(path) for g in globs)


def blocked_by(path: str) -> str | None:
    for glob, unless in BLOCK:
        if _regex(glob).match(path) and not matches(path, unless):
            return glob
    return None


def reason(file: dict, head_ref: str) -> str | None:
    """Why one changed file needs a maintainer, or None when it is low risk."""
    path, status = file.get("filename", ""), file.get("status", "")
    if status not in ("added", "modified"):
        return f"status {status or 'unknown'} (only added or modified files qualify)"
    if path == ECOSYSTEM_FILE and head_ref == ECOSYSTEM_BRANCH:
        return None
    glob = blocked_by(path)
    if glob:
        return f"on the blocklist ({glob})"
    if matches(path, DOCS) or matches(path, TESTS):
        return None
    if matches(path, COPY):
        return None if status == "modified" else "new copy page (only edits to existing pages qualify)"
    return "not on the allowlist"


def decide(files: list[dict], head_ref: str) -> dict:
    blocked = [{"file": f.get("filename", ""), "reason": r} for f in files if (r := reason(f, head_ref))]
    return {"eligible": bool(files) and not blocked, "blocked": blocked}


def _flatten(data) -> list[dict]:
    # `gh api --paginate --slurp` gives a list of pages; a single call gives one page.
    if data and all(isinstance(page, list) for page in data):
        return [f for page in data for f in page]
    return data


def main(files_path: str, head_ref: str) -> int:
    with open(files_path, encoding="utf-8") as fh:
        files = _flatten(json.load(fh))
    print(json.dumps(decide(files, head_ref)))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    sys.exit(main(sys.argv[1], sys.argv[2]))
