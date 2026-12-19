"""File the player reports from everloot.app/report as GitHub issues (.github/workflows/player-reports.yml).

Game reports (sent from inside the game with an upload) reach this job only after someone chose "file" on
/ops/reports; the RPC holds the rest back. Reads the unfiled rows through Supabase's REST RPC (`unfiled_player_reports`, at most 20 a run), opens one issue
per row in the bug template's shape, labelled bug, player-report and tool:<slug>, then marks the row filed
(`mark_player_report_filed`). A row another run filed first closes the duplicate issue it just made, so two runs
never leave two open issues. The email, the address hash and the user agent never reach this script: the RPC
does not return them.

Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GITHUB_TOKEN, GITHUB_REPOSITORY (owner/repo).
"""
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any, Callable

MAX_PER_RUN = 20
TITLE_CHARS = 70
AREA_NAMES = {"addon": "Addon (in game)", "site": "everloot.app", "desktop": "Desktop App", "data": "Data"}

HttpFn = Callable[[str, str, dict[str, str], bytes | None], tuple[int, Any]]


def http(method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, Any]:
    request = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            text = response.read().decode("utf-8")
            return response.status, (json.loads(text) if text else None)
    except urllib.error.HTTPError as error:
        text = error.read().decode("utf-8", "replace")
        try:
            return error.code, json.loads(text)
        except ValueError:
            return error.code, text


def tool_label(tool: str) -> str:
    """The slug the form stored, readable: 'profit-in-the-profession-window' -> 'Profit in the profession window'."""
    words = [w for w in tool.split("-") if w]
    if not words:
        return "Something else"
    return (words[0].capitalize() + " " + " ".join(words[1:])).strip()


def issue_title(row: dict[str, Any]) -> str:
    what = " ".join(str(row.get("what") or "").split())
    short = what if len(what) <= TITLE_CHARS else what[:TITLE_CHARS].rsplit(" ", 1)[0] + "…"
    return f"{tool_label(str(row.get('tool') or ''))}: {short}"


def issue_body(row: dict[str, Any]) -> str:
    def block(text: str) -> str:
        text = str(text or "").strip()
        return f"```text\n{text}\n```" if text else "_(none)_"

    area = AREA_NAMES.get(str(row.get("area")), str(row.get("area")))
    intro = (
        "Sent from inside the game with the player's next upload, and reviewed by the team before filing."
        if row.get("source") == "game"
        else "Filed from the report form on everloot.app (no account). The reporter's email, if any, stays private with the team."
    )
    parts = [
        intro,
        "",
        f"### Where\n{area}",
        f"### Tool\n{tool_label(str(row.get('tool') or ''))}",
        f"### What happened, and what you expected\n{str(row.get('what') or '').strip()}",
        f"### How to make it happen again\n{str(row.get('steps') or '').strip() or '_(not given)_'}",
    ]
    if row.get("area") == "addon":
        parts.append(f"### Addon status\n{block(str(row.get('status_block') or ''))}")
    page = str(row.get("page") or "").strip()
    parts.append(f"### Page or version\n{page or '_(not given)_'}")
    parts.append(f"\n<!-- player-report {row.get('id')} received {row.get('created_at')} -->")
    return "\n\n".join(parts)


def labels(row: dict[str, Any]) -> list[str]:
    tool = str(row.get("tool") or "something-else")
    return ["bug", "player-report", f"tool:{tool}"]


class Filer:
    def __init__(self, env: dict[str, str], http_fn: HttpFn = http, log: Callable[[str], None] = print) -> None:
        self.supabase = env["SUPABASE_URL"].rstrip("/")
        self.secret = env["SUPABASE_SERVICE_ROLE_KEY"]
        self.token = env["GITHUB_TOKEN"]
        self.repo = env["GITHUB_REPOSITORY"]
        self.http = http_fn
        self.log = log

    def rpc(self, name: str, args: dict[str, Any]) -> tuple[int, Any]:
        headers = {"apikey": self.secret, "authorization": f"Bearer {self.secret}", "content-type": "application/json"}
        return self.http("POST", f"{self.supabase}/rest/v1/rpc/{name}", headers, json.dumps(args).encode("utf-8"))

    def github(self, method: str, path: str, body: dict[str, Any] | None = None) -> tuple[int, Any]:
        headers = {"authorization": f"Bearer {self.token}", "accept": "application/vnd.github+json", "content-type": "application/json",
                   "user-agent": "everloot-player-reports"}
        return self.http(method, f"https://api.github.com/repos/{self.repo}{path}", headers, json.dumps(body).encode("utf-8") if body is not None else None)

    def run(self) -> int:
        status, rows = self.rpc("unfiled_player_reports", {"p_limit": MAX_PER_RUN})
        if status != 200 or not isinstance(rows, list):
            self.log(f"unfiled_player_reports answered {status}: {rows!r}"[:300])
            return 1
        if not rows:
            self.log("no unfiled player reports")
            return 0
        failures = 0
        for row in rows[:MAX_PER_RUN]:
            status, issue = self.github("POST", "/issues", {"title": issue_title(row), "body": issue_body(row), "labels": labels(row)})
            if status != 201 or not isinstance(issue, dict) or not isinstance(issue.get("number"), int):
                failures += 1
                self.log(f"report {row.get('id')}: issue creation answered {status}")
                continue
            number = issue["number"]
            status, marked = self.rpc("mark_player_report_filed", {"p_id": row.get("id"), "p_issue": number})
            if status == 200 and marked is True:
                self.log(f"report {row.get('id')} filed as #{number}")
            elif status == 200 and marked is False:
                # Another run filed this report first: close the copy this one made.
                self.github("PATCH", f"/issues/{number}", {"state": "closed", "state_reason": "not_planned"})
                self.github("POST", f"/issues/{number}/comments", {"body": "Duplicate of a report another run filed moments earlier; closed."})
                self.log(f"report {row.get('id')} was already filed; closed duplicate #{number}")
            else:
                failures += 1
                self.log(f"report {row.get('id')}: issue #{number} made but the row could not be marked ({status}); it will be refiled and closed as a duplicate next run")
        return 1 if failures else 0


def main() -> int:
    missing = [name for name in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GITHUB_TOKEN", "GITHUB_REPOSITORY") if not os.environ.get(name)]
    if missing:
        print("missing: " + ", ".join(missing), file=sys.stderr)
        return 2
    return Filer({k: os.environ[k] for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "GITHUB_TOKEN", "GITHUB_REPOSITORY")}).run()


if __name__ == "__main__":
    sys.exit(main())
