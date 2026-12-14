"""Run: python scripts/test_auto_merge_eligible.py"""
import json
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(__file__))
from auto_merge_eligible import author_reason, decide, reason  # noqa: E402


def f(path: str, status: str = "modified") -> dict:
    return {"filename": path, "status": status}


BRANCH = "openbot/docs-fix"
ECO = "data/ecosystem"
OWNER = ["CDVolvik"]

# Allowed: docs, tests, copy edits.
for ok in [
    f("docs/RELEASING.md"),
    f("docs/specs/deep/one.md", "added"),
    f("README.md"),
    f("ROADMAP.md"),
    f("CONTRIBUTING.md"),
    f("kb/README.md"),
    f("desktop/README.md"),
    f("web/src/app/news/page.test.tsx"),
    f("web/src/lib/ecosystem.test.ts", "added"),
    f("kb/test/answer-sources.test.ts"),
    f("kb/test/__snapshots__/answer-sources.test.ts.snap"),
    f("addon/tests/run_all.py"),
    f("desktop/test/main.test.ts"),
    f("companion/test/uploader.test.ts"),
    f("supabase/tests/rls.sql"),
    f("kb/guides/disenchanting.md"),
    f("kb/wiki/zones/elwynn.md"),
]:
    assert reason(ok, BRANCH) is None, ok

# Needs a maintainer, with the reason.
for bad, why in [
    (f(".github/workflows/auto-merge.yml"), "blocklist"),
    (f(".github/CODEOWNERS"), "blocklist"),
    (f("AGENTS.md"), "blocklist"),
    (f("docs/AGENTS.md"), "blocklist"),
    (f("CHANGELOG.md"), "blocklist"),
    (f("SECURITY.md"), "blocklist"),
    (f("LICENSE"), "blocklist"),
    (f("TRADEMARKS.md"), "blocklist"),
    (f("THIRD_PARTY.md"), "blocklist"),
    (f("addon/core.lua"), "blocklist"),
    (f("addon/README.md"), "blocklist"),
    (f("web/README.md"), "blocklist"),
    (f("web/src/app/page.tsx"), "blocklist"),
    (f("web/src/lib/__snapshots__/x.test.ts.snap"), "blocklist"),
    (f("web/test/e2e.test.ts"), "blocklist"),
    (f("supabase/migrations/001.sql"), "blocklist"),
    (f("kb/news/2026-12-13-post.md"), "blocklist"),
    (f("kb/src/cli.ts"), "blocklist"),
    (f("scripts/check_pr_title.py"), "blocklist"),
    (f("packages/protocol/README.md"), "blocklist"),
    (f("kb/package.json"), "blocklist"),
    (f("kb/test/package.json"), "blocklist"),
    (f("package-lock.json"), "blocklist"),
    (f("kb/test/fixtures/config.yml"), "blocklist"),
    (f("docs/site.yaml"), "blocklist"),
    (f("web/wrangler.toml"), "blocklist"),
    (f("server.json"), "blocklist"),
    (f(".env.example"), "blocklist"),
    (f("kb/test/.env"), "blocklist"),
    (f("kb/changes/ecosystem.json"), "allowlist"),
    (f("docs/diagram.png"), "allowlist"),
    (f("kb/curated/ecosystem.json"), "allowlist"),
    (f("Dockerfile"), "allowlist"),
    (f("kb/guides/new-guide.md", "added"), "new copy page"),
    (f("docs/old.md", "removed"), "status removed"),
    (f("kb/test/x.test.ts", "renamed"), "status renamed"),
    (f("docs/x.md", "copied"), "status copied"),
    (f("docs/x.md", "changed"), "status changed"),
]:
    got = reason(bad, BRANCH)
    assert got and why in got, (bad, got)

# The ecosystem data file qualifies only on its rolling branch, edited in place, and alone.
assert reason(f("kb/changes/ecosystem.json"), ECO) is None
assert reason(f("kb/changes/ecosystem.json"), BRANCH) is not None
assert reason(f("kb/changes/ecosystem.json", "removed"), ECO) is not None
assert reason(f("kb/changes/ecosystem.json", "added"), ECO) is not None
for other in (f("kb/src/x.ts"), f("docs/a.md"), f("kb/test/a.test.ts")):
    assert reason(other, ECO) is not None, other
    assert decide([f("kb/changes/ecosystem.json"), other], ECO, "github-actions[bot]", OWNER)["eligible"] is False
assert decide([f("kb/changes/ecosystem.json")], ECO, "github-actions[bot]", OWNER)["eligible"] is True
assert decide([f("kb/changes/ecosystem.json")], ECO, "CDVolvik", OWNER)["eligible"] is True

# Authors: only the allowed list, and the shared Actions bot only on the rolling data pull request.
assert author_reason("CDVolvik", BRANCH, OWNER) is None
assert author_reason("someone", BRANCH, OWNER) is not None
assert author_reason("", BRANCH, OWNER) is not None
assert author_reason("github-actions[bot]", BRANCH, OWNER) is not None
assert author_reason("github-actions[bot]", BRANCH, OWNER + ["github-actions[bot]"]) is not None
assert author_reason("github-actions[bot]", ECO, OWNER) is None
d = decide([f("docs/a.md")], BRANCH, "someone", OWNER)
assert d["eligible"] is False and d["blocked"][0]["file"] == "(author)", d
assert decide([f("docs/a.md")], BRANCH, "github-actions[bot]", OWNER)["eligible"] is False

# One bad file makes the whole pull request need a maintainer, and it is named.
d = decide([f("docs/a.md"), f("web/src/app/page.tsx"), f("kb/test/a.test.ts")], BRANCH, "CDVolvik", OWNER)
assert d["eligible"] is False and [b["file"] for b in d["blocked"]] == ["web/src/app/page.tsx"], d
assert decide([f("docs/a.md"), f("kb/test/a.test.ts")], BRANCH, "CDVolvik", OWNER) == {"eligible": True, "blocked": []}
# No files is never eligible.
assert decide([], BRANCH, "CDVolvik", OWNER)["eligible"] is False

# The command line takes one page or a list of pages (gh api --paginate --slurp).
here = os.path.dirname(os.path.abspath(__file__))
for payload in ([f("docs/a.md")], [[f("docs/a.md")], [f("README.md")]], [[f("docs/a.md")], [f("web/src/x.ts")]]):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
        json.dump(payload, tmp)
    out = subprocess.run(
        [sys.executable, os.path.join(here, "auto_merge_eligible.py"), tmp.name, BRANCH, "CDVolvik", "CDVolvik other"],
        capture_output=True, text=True, check=True,
    ).stdout
    os.unlink(tmp.name)
    want = not any("web/src/x.ts" in json.dumps(p) for p in payload)
    assert json.loads(out)["eligible"] is want, (payload, out)

print("ok")
