# Addon smoke check (10 minutes, in game)

Run this on the exact build that is about to go public: the daily Alpha the testers have been playing,
installed from its GitHub pre-release zip. The testers and the maintainer run it together; one passing
run is enough, and any failure stops the public release (see [Daily addon releases](RELEASING.md#daily-addon-releases)).

Before you start: show Lua errors (an error-catching addon such as BugSack, or the game's own script error
setting), and use a character that has a profession cooldown and at least one known flight path.

| # | Step | Pass when |
|---|---|---|
| 1 | Install the zip, log in | No Lua error on login or on the first `/reload` |
| 2 | `/everloot version` | Prints the version you meant to test (for example `0.3.44-nightly.20261212.39`) |
| 3 | `/everloot status` | Shows that version, every module loaded, nothing marked failed |
| 4 | `/everloot options` | The options window opens; change one setting, `/reload`, the setting is kept; put it back |
| 5 | Tracker: `/everloot tracker` (or Window, Professions tab, Show tracker) | The cooldown panel shows; run it again, it hides; again, it shows |
| 6 | Profession cooldowns | Each cooldown on the character shows with a sensible time left, including the Salt Shaker if the character has one |
| 7 | Salt Shaker in the bank (only if the character has one) | Move it to the bank and close the bank: write down whether its timer stays. Known open question, #1929 |
| 8 | Flight bar | Take a flight: the bar appears with a time, counts down, and goes away on landing |
| 9 | `/everloot flight off`, then `/everloot flight on` | The bar is hidden while off and back on the next flight |
| 10 | Log out and back in | Everything above still works; still no Lua errors |

Every fix that cannot be covered by an addon test adds a row here (see the rule in
[Daily addon releases](RELEASING.md#daily-addon-releases)). Keep the whole list under ten minutes; drop a row
once a test covers it.

## Recording a run

Paste this into the release pull request (testers without a GitHub account send it to the maintainer, who
pastes it):

```text
Smoke check
Build: <version from /everloot version>
Client build: <Forever client version>
Run by: <names or handles>
Date (UTC): <yyyy-mm-dd hh:mm>
Result: pass | fail
Steps that failed, with issue links: <none, or #number per step>
Step 7 (Salt Shaker in bank): timer stayed | timer cleared | not tested
```
