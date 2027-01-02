"""Run: python scripts/test_discord_bridge.py"""
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(__file__))
import discord_bridge  # noqa: E402
from discord_bridge import (  # noqa: E402
    already_posted, announces_release, defuse_mentions, feed_commits, greeting, idea_reply, idea_status, joins_to_greet, kind_of,
    weekly_text, feed_pull_request, is_bridged, issue_body, issue_status,
    known_issues_text, over_daily_limit, snowflake_time, status_reply,
)


def issue(state="open", labels=(), reason=None, login="github-actions[bot]", body="x <!-- discord-thread:123 -->"):
    return {"state": state, "state_reason": reason, "labels": [{"name": n} for n in labels],
            "user": {"login": login}, "body": body, "html_url": "https://github.com/Everloot/everloot/issues/9",
            "title": "Map pins vanish"}


# Status: labels and close reason decide the tag on the Discord post.
assert issue_status(issue()) == "Tracked"
assert issue_status(issue(labels=["from-discord", "confirmed"])) == "Confirmed"
assert issue_status(issue(labels=["confirmed", "needs-info"])) == "Needs info"
assert issue_status(issue("closed", reason="completed")) == "Fixed"
assert issue_status(issue("closed", ["cant-reproduce"], reason="not_planned")) == "Can't reproduce"
assert issue_status(issue("closed", ["duplicate"], reason="not_planned")) == "Closed"
assert issue_status(issue("closed", ["confirmed"], reason="completed")) == "Fixed"
for s in ("Tracked", "Confirmed", "Needs info", "Fixed", "Can't reproduce", "Closed"):
    assert "issues/9" in status_reply(s, issue())

# Only issues the bridge itself opened can change a Discord post.
assert is_bridged(issue(labels=["from-discord"]))
assert not is_bridged(issue(labels=["from-discord"], login="someone"))
assert not is_bridged(issue(labels=["bug"]))
assert not is_bridged(issue(labels=["from-discord"], body="no marker here"))
assert not is_bridged(issue(labels=["from-discord"], body=None))

# Discord text can't ping GitHub users or teams; e-mail-like text and lone @ stay readable.
assert defuse_mentions("thanks @octocat and @Everloot/maintainers") == "thanks @​octocat and @​Everloot/maintainers"
assert defuse_mentions("a @ b") == "a @ b"

# The issue body quotes the post, credits the reporter, links back and carries the marker.
thread = {"id": "1561300000000000000", "owner_id": "42", "name": "Map pins vanish"}
starter = {"author": {"username": "thrall", "global_name": "Thrall @everyone"}, "content": "Pins vanish\nafter /reload @octocat",
           "attachments": [{"filename": "shot.png", "url": "https://cdn.discordapp.com/a/shot.png"}]}
body = issue_body(thread, starter, ["Addon"])
assert "> Pins vanish\n> after /reload @​octocat" in body
assert "**Thrall @​everyone**" in body
assert "https://discord.com/channels/1561174605580992603/1561300000000000000" in body
assert "Area: Addon" in body and "[shot.png](https://cdn.discordapp.com/a/shot.png)" in body
assert body.rstrip().endswith("<!-- discord-thread:1561300000000000000 -->")
assert "> (no text)" in issue_body(thread, {"author": {"username": "u"}, "content": "", "attachments": []}, [])

# Snowflakes carry their creation time; three reports a day per person, older ones don't count.
assert snowflake_time("0") == datetime(2015, 1, 1, tzinfo=timezone.utc)
now = snowflake_time(thread["id"])
day = timedelta(days=1)


def at(t, owner="42"):
    ms = int((t.timestamp() * 1000) - 1420070400000)
    return {"id": str(ms << 22), "owner_id": owner}


recent = [at(now - timedelta(hours=h)) for h in (1, 2, 3)]
assert over_daily_limit(thread, recent, now)
assert not over_daily_limit(thread, recent[:2], now)
assert not over_daily_limit(thread, recent[:2] + [at(now - day - timedelta(hours=1))], now)
assert not over_daily_limit(thread, [at(now, "7")] * 5, now)

# Known issues: empty state, area names, and a cap of 25 rows.
assert "No known issues" in known_issues_text([])
row = {"title": "Upload stalls", "html_url": "https://x/1", "labels": [{"name": "web"}, {"name": "known-issue"}]}
assert known_issues_text([row]) == "• [Upload stalls](https://x/1) · Website"
assert known_issues_text([row] * 30).endswith("…and 5 more on GitHub.")

# Feed: the half-hourly data merges are skipped; data/ pull requests too.
c = lambda msg, user="CDVolvik": {"id": "abcdef1234", "url": "https://x/c", "message": msg, "author": {"name": "Carlos", "username": user}}
assert feed_commits([c("feat(web): talent tiles\n\nbody"), c("Changes: refresh blue posts and builds")]) == \
    ["[`abcdef1`](https://x/c) feat(web): talent tiles · CDVolvik"]
assert feed_commits([c("fix: x", user=None)]) == ["[`abcdef1`](https://x/c) fix: x · Carlos"]
assert not feed_pull_request({"head": {"ref": "data/changes"}})
assert feed_pull_request({"head": {"ref": "game-build/wow_classic-70450-1a2b3c4d"}})

# Releases: addon and desktop tags are announced, once; nightly builds and the protocol package are not.
assert announces_release("addon-v0.3.23") and announces_release("desktop-v0.1.22")
assert announces_release("addon-v0.4.0-beta.1")
assert not announces_release("nightly-20261115.37")
assert not announces_release("protocol-v2.2.0")
assert not announces_release("addon-v0.3.23/../../x") and not announces_release("") and not announces_release(None)
post = lambda tag, author="1": {"author": {"id": author}, "embeds": [{"title": "x", "footer": {"text": tag}}]}
assert already_posted("desktop-v0.1.22", [post("addon-v0.3.23"), post("desktop-v0.1.22")], "1")
assert not already_posted("desktop-v0.1.22", [post("desktop-v0.1.22", author="2")], "1")
assert not already_posted("desktop-v0.1.22", [post("desktop-v0.1.21"), {"author": {"id": "1"}, "embeds": []}], "1")
assert not already_posted("addon-v0.3.23", [{"author": {"id": "1"}, "content": "hi"}], "1")

# Suggestions: `planned` label and the close reason decide the tag; the kind comes from the label.
assert idea_status(issue(labels=["idea", "from-discord"])) == "Under review"
assert idea_status(issue(labels=["idea", "planned"])) == "Planned"
assert idea_status(issue("closed", ["idea", "planned"], reason="completed")) == "Shipped"
assert idea_status(issue("closed", ["idea"], reason="not_planned")) == "Declined"
for s in ("Under review", "Planned", "Shipped", "Declined"):
    assert "issues/9" in idea_reply(s, issue())
assert kind_of(issue(labels=["idea", "from-discord"])) == "idea" and kind_of(issue(labels=["bug", "from-discord"])) == "bug"
assert "in #ideas:" in issue_body(thread, starter, [], "ideas")
assert "in #help:" in issue_body(thread, starter, [])

# Greeting: only Discord's "joined" messages (type 7) from the last hour that the bot hasn't answered.
now = datetime(2026, 11, 15, 12, 0, tzinfo=timezone.utc)
def snow(at):  # a snowflake for a time
    return str((int(at.timestamp() * 1000) - 1420070400000) << 22)
join = {"id": snow(now - timedelta(minutes=20)), "type": 7, "author": {"id": "42"}}
old_join = {"id": snow(now - timedelta(hours=3)), "type": 7, "author": {"id": "43"}}
chat = {"id": snow(now - timedelta(minutes=5)), "type": 0, "author": {"id": "44"}}
assert joins_to_greet([chat, join, old_join], "bot", now) == [join]
reply = {"id": snow(now), "type": 19, "author": {"id": "bot"}, "message_reference": {"message_id": join["id"]}}
assert joins_to_greet([reply, join], "bot", now) == []
assert "<@42>" in greeting("42") and "<@204042107856486401>" in greeting("42")

# Weekly post: new things everywhere plus addon and app fixes, newest first, the limit shared across areas.
pr = lambda title, n=1, day=1: {"title": title, "html_url": f"https://github.com/Everloot/everloot/pull/{n}",
                                "pull_request": {"merged_at": f"2026-11-{day:02d}T10:00:00Z"}}
week = weekly_text([pr("feat(web): show one-day auction price changes", 1, 3), pr("chore(web): bump hono"), pr("fix(addon): name uploads", 2),
                    pr("fix(web): sitemap answers 503"), pr("perf(mcp): cache answers", 3), pr("feat(companion): tray icon", 4),
                    pr("feat(web): newer thing", 5, 9), pr("data(game-data): refresh")], "MORE")
assert week.splitlines() == ["**Site**", "• [Newer thing](https://github.com/Everloot/everloot/pull/5)",
                             "• [Show one-day auction price changes](https://github.com/Everloot/everloot/pull/1)",
                             "**Addon**", "• [Name uploads](https://github.com/Everloot/everloot/pull/2)",
                             "**Desktop App**", "• [Tray icon](https://github.com/Everloot/everloot/pull/4)"], week
assert weekly_text([pr("chore(kb): x"), pr("docs(web): y"), pr("fix(web): z")], "MORE") == ""
many = weekly_text([pr(f"feat(web): thing {i}", i, 1 + i % 28) for i in range(30)] + [pr("feat(addon): one", 99)], "MORE", limit=15)
assert many.count("• ") == 15 and "[One]" in many and many.endswith("…and 16 more: MORE"), many

# Wiring: a sync run against fake Discord and GitHub turns one new post in each forum into the right issue,
# greets a fresh join once, and leaves the rest alone.
calls = []
BUG_TAGS = [{"name": n, "id": "b" + n} for n in ("Bug", "Question", "Addon", "Website", "MCP / AI", "Desktop") + discord_bridge.STATUS_TAGS]
IDEA_TAG_LIST = [{"name": n, "id": "i" + n} for n in discord_bridge.IDEA_TAGS]
fresh = {"id": snow(datetime.now(timezone.utc) - timedelta(minutes=2)), "type": 7, "author": {"id": "77"}}
def fake_discord(method, path, body=None):
    calls.append((method, path, body))
    if path == "/users/@me":
        return {"id": "bot"}
    if path == f"/channels/{discord_bridge.HELP}":
        return {"available_tags": BUG_TAGS}
    if path == f"/channels/{discord_bridge.IDEAS}":
        return {"available_tags": IDEA_TAG_LIST}
    if path.endswith("/threads/active"):
        return {"threads": [{"id": "900", "parent_id": discord_bridge.HELP, "owner_id": "5", "name": "Map pins vanish", "applied_tags": ["bBug", "bAddon"]},
                            {"id": "902", "parent_id": discord_bridge.HELP, "owner_id": "8", "name": "How do I upload?", "applied_tags": ["bQuestion"]},
                            {"id": "903", "parent_id": discord_bridge.HELP, "owner_id": "bot", "name": discord_bridge.KNOWN_TITLE, "applied_tags": [],
                             "thread_metadata": {"archived": True}},
                            {"id": "901", "parent_id": discord_bridge.IDEAS, "owner_id": "6", "name": "Dark mode", "applied_tags": []}]}
    if "/threads/archived/" in path:
        return {"threads": []}
    if path in ("/channels/900/messages/900", "/channels/901/messages/901"):
        return {"author": {"username": "player"}, "content": "text", "attachments": []}
    if path.startswith(f"/channels/{discord_bridge.GENERAL}/messages?"):
        return [fresh]
    if path.startswith("/channels/903/messages"):
        return [{"id": "904", "author": {"id": "bot"}, "embeds": [{"description": "old list"}]},
                {"id": "903", "author": {"id": "bot"}, "embeds": [], "content": "How #help works"}] if method == "GET" else {}
    return {"id": "m1"}
opened = []
def fake_github(method, path, body=None):
    if method == "POST" and path.endswith("/issues"):
        opened.append(body)
        return {"number": len(opened), "html_url": f"https://github.com/Everloot/everloot/issues/{len(opened)}"}
    return []
discord_bridge.discord, discord_bridge.github = fake_discord, fake_github
os.environ.update(GITHUB_EVENT_NAME="schedule", GITHUB_EVENT_PATH=__file__,SCHEDULE="*/10 * * * *")
real_load = discord_bridge.json.load
discord_bridge.json.load = lambda f: {}
try:
    discord_bridge.main()
finally:
    discord_bridge.json.load = real_load
assert [(o["title"], o["labels"]) for o in opened] == [("Map pins vanish", ["bug", "from-discord", "needs-triage", "addon"]),
                                                         ("Dark mode", ["idea", "from-discord", "needs-triage"])], opened
tagged = {path: body["applied_tags"] for method, path, body in calls if method == "PATCH" and body and "applied_tags" in body}
assert tagged == {"/channels/900": ["bBug", "bAddon", "bTracked"], "/channels/901": ["iUnder review"]}, tagged
# The question (902) stays in Discord; the list (the latest bot message in the pinned post 903) is unarchived and
# edited in place; the post's opening text is left alone.
assert not any("/channels/902" in path for method, path, body in calls if method != "GET"), calls
assert ("PATCH", "/channels/903", {"archived": False}) in calls
assert any(method == "PATCH" and path == "/channels/903/messages/904" for method, path, body in calls)
assert not any(path == "/channels/903/messages/903" for method, path, body in calls if method != "GET")
assert not any(method == "POST" and path == f"/channels/{discord_bridge.HELP}/threads" for method, path, body in calls)
greets = [body for method, path, body in calls if method == "POST" and path == f"/channels/{discord_bridge.GENERAL}/messages"]
assert len(greets) == 1 and greets[0]["message_reference"] == {"message_id": fresh["id"]}
assert greets[0]["allowed_mentions"] == {"parse": [], "users": ["77", discord_bridge.MAINTAINER]}

# A new pull request is one post in #github-feed, and starts no sync.
calls.clear()
opened_pr = {"pull_request": {"number": 7, "title": "fix(web): a test", "html_url": "https://github.com/Everloot/everloot/pull/7", "draft": True,
                              "user": {"login": "someone"}, "head": {"ref": "fix/a-test"}}}
os.environ["GITHUB_EVENT_NAME"] = "pull_request"
discord_bridge.json.load = lambda f: opened_pr
try:
    discord_bridge.main()
finally:
    discord_bridge.json.load = real_load
assert [(method, path) for method, path, body in calls] == [("POST", f"/channels/{discord_bridge.GITHUB_FEED}/messages")], calls
embed = calls[0][2]["embeds"][0]
assert (embed["title"], embed["description"]) == ("#7 fix(web): a test", "Draft pull request by someone"), embed
assert calls[0][2]["allowed_mentions"]["parse"] == [], calls

print("discord_bridge: all tests passed")
