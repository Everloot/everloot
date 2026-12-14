"""Decide whether a pull request may be auto-merged: its author may use auto-merge, every changed file is low risk
(docs, tests, copy edits) and nothing is deleted or renamed. The blocklist wins over the allowlist. The rolling
data/ecosystem pull request is the one exception: it qualifies only when it changes kb/changes/ecosystem.json and
nothing else, and it is the only pull request the shared Actions bot account may have merged. Used by
.github/workflows/auto-merge.yml, which reads the file list from the API and never checks out the pull request's code.

Run: python scripts/auto_merge_eligible.py FILES_JSON HEAD_REF AUTHOR ALLOWED_AUTHORS
  FILES_JSON is the GitHub "list pull request files" response (one array, or several from --paginate --slurp).
  ALLOWED_AUTHORS is a space-separated list of logins.
  Prints a JSON object {"eligible": bool, "blocked": [{"file", "reason"}]}."""
import json
import re
import sys

ECOSYSTEM_BRANCH = "data/ecosystem"
ECOSYSTEM_FILE = "kb/changes/ecosystem.json"
# The login the ecosystem refresh opens its pull request with when it runs on the default token. Any workflow can act
# as this account, so it never qualifies through ALLOWED_AUTHORS, only on the rolling data pull request.
ACTIONS_BOT = "github-actions[bot]"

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
    if head_ref == ECOSYSTEM_BRANCH:
        # The rolling data pull request carries one data file, edited in place, and nothing else.
        if path == ECOSYSTEM_FILE and status == "modified":
            return None
        return f"the {ECOSYSTEM_BRANCH} pull request may only edit {ECOSYSTEM_FILE}"
    if status not in ("added", "modified"):
        return f"status {status or 'unknown'} (only added or modified files qualify)"
    glob = blocked_by(path)
    if glob:
        return f"on the blocklist ({glob})"
    if matches(path, DOCS) or matches(path, TESTS):
        return None
    if matches(path, COPY):
        return None if status == "modified" else "new copy page (only edits to existing pages qualify)"
    return "not on the allowlist"


def author_reason(author: str, head_ref: str, allowed: list[str]) -> str | None:
    """Why this author's pull request needs a maintainer, or None when it may be auto-merged."""
    if author == ACTIONS_BOT:
        return None if head_ref == ECOSYSTEM_BRANCH else f"{ACTIONS_BOT} qualifies only on {ECOSYSTEM_BRANCH}"
    return None if author and author in allowed else f"author {author or 'unknown'} is not on the auto-merge list"


def decide(files: list[dict], head_ref: str, author: str, allowed: list[str]) -> dict:
    blocked = [{"file": f.get("filename", ""), "reason": r} for f in files if (r := reason(f, head_ref))]
    who = author_reason(author, head_ref, allowed)
    if who:
        blocked.insert(0, {"file": "(author)", "reason": who})
    return {"eligible": bool(files) and not blocked, "blocked": blocked}


def _flatten(data) -> list[dict]:
    # `gh api --paginate --slurp` gives a list of pages; a single call gives one page.
    if data and all(isinstance(page, list) for page in data):
        return [f for page in data for f in page]
    return data


def main(files_path: str, head_ref: str, author: str, allowed: str) -> int:
    with open(files_path, encoding="utf-8") as fh:
        files = _flatten(json.load(fh))
    print(json.dumps(decide(files, head_ref, author, allowed.split())))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 5:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    sys.exit(main(*sys.argv[1:]))
