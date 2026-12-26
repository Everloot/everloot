"""python scripts/test_file_player_reports.py: the filing job against a fake HTTP layer."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import file_player_reports as job  # noqa: E402

ENV = {"SUPABASE_URL": "https://db.example/", "SUPABASE_SERVICE_ROLE_KEY": "service", "GITHUB_TOKEN": "gh", "GITHUB_REPOSITORY": "Everloot/everloot"}
ROW = {"id": "11111111-1111-1111-1111-111111111111", "created_at": "2026-12-06T08:00:00+00:00", "area": "addon", "tool": "profit-in-the-profession-window",
       "what": "The Profit button is missing on the Alchemy window since the update, and the list never opens.", "steps": "Open Alchemy",
       "status_block": "Everloot 0.3.38 (abcd)\n  options: ready", "page": ""}


class Fake:
    def __init__(self, rows, marked=(True,), issue_status=201):
        self.rows, self.marked, self.issue_status = rows, list(marked), issue_status
        self.calls = []
        self.next_issue = 1810

    def __call__(self, method, url, headers, body):
        data = json.loads(body) if body else None
        self.calls.append((method, url, headers, data))
        if url.endswith("/rpc/unfiled_player_reports"):
            assert headers["authorization"] == "Bearer service" and data == {"p_limit": 20}
            return 200, self.rows
        if url.endswith("/rpc/mark_player_report_filed"):
            return 200, self.marked.pop(0)
        if url.endswith("/issues") and method == "POST":
            assert headers["authorization"] == "Bearer gh"
            number, self.next_issue = self.next_issue, self.next_issue + 1
            return self.issue_status, {"number": number} if self.issue_status == 201 else {"message": "no"}
        if "/issues/" in url:
            return 200, {}
        raise AssertionError(url)


def issue_calls(fake):
    return [c for c in fake.calls if c[1].endswith("/issues") and c[0] == "POST"]


# Nothing to file: one read, no GitHub call.
fake = Fake([])
assert job.Filer(ENV, fake, lambda *_: None).run() == 0 and len(fake.calls) == 1

# One report: the issue carries the template's sections, the labels and the marker; the row is then marked with its number.
fake = Fake([ROW])
assert job.Filer(ENV, fake, lambda *_: None).run() == 0
(issue,) = issue_calls(fake)
assert issue[3]["title"] == "Profit in the profession window: The Profit button is missing on the Alchemy window since the update,…", issue[3]["title"]
assert issue[3]["labels"] == ["bug", "player-report", "tool:profit-in-the-profession-window"]
body = issue[3]["body"]
for part in ("### Where\nAddon (in game)", "### Tool\nProfit in the profession window", "### What happened", "### How to make it happen again\nOpen Alchemy",
             "### Addon status\n```text\nEverloot 0.3.38 (abcd)\n  options: ready\n```", "### Page or version\n_(not given)_", "<!-- player-report 11111111-1111-1111-1111-111111111111"):
    assert part in body, part
assert "email" not in body.lower().replace("the reporter's email, if any, stays private", "")
mark = [c for c in fake.calls if c[1].endswith("/rpc/mark_player_report_filed")]
assert mark[0][3] == {"p_id": ROW["id"], "p_issue": 1810}

# A site report has no status block section, and a short description keeps its whole text in the title.
site = dict(ROW, area="site", tool="search", what="Search finds nothing for Arcanite Bar.", page="https://everloot.app/search?q=arcanite")
fake = Fake([site])
assert job.Filer(ENV, fake, lambda *_: None).run() == 0
(issue,) = issue_calls(fake)
assert issue[3]["title"] == "Search: Search finds nothing for Arcanite Bar."
assert "### Addon status" not in issue[3]["body"] and "### Page or version\nhttps://everloot.app/search?q=arcanite" in issue[3]["body"]

# A game report says it came from inside the game and keeps its status block; a row without a source is a form row.
fake = Fake([dict(ROW, source="game")])
assert job.Filer(ENV, fake, lambda *_: None).run() == 0
(issue,) = issue_calls(fake)
assert issue[3]["body"].startswith("Sent from inside the game") and "### Addon status" in issue[3]["body"]
assert job.issue_body(ROW).startswith("Filed from the report form")

# Filed by another run first: the copy is closed as not planned and the run still succeeds.
fake = Fake([ROW], marked=(False,))
assert job.Filer(ENV, fake, lambda *_: None).run() == 0
closes = [c for c in fake.calls if c[0] == "PATCH"]
assert closes and closes[0][1].endswith("/issues/1810") and closes[0][3] == {"state": "closed", "state_reason": "not_planned"}

# GitHub refusing the issue: the row stays unfiled (no mark call) and the run fails.
fake = Fake([ROW], issue_status=422)
assert job.Filer(ENV, fake, lambda *_: None).run() == 1
assert not [c for c in fake.calls if c[1].endswith("/rpc/mark_player_report_filed")]

# More than the per-run cap is cut at the cap.
fake = Fake([dict(ROW, id=f"id-{i}") for i in range(25)], marked=[True] * 25)
assert job.Filer(ENV, fake, lambda *_: None).run() == 0 and len(issue_calls(fake)) == 20

print("file_player_reports: ok")
