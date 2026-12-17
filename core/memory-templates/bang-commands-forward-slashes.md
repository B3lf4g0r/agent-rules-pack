---
name: bang-commands-forward-slashes
description: Windows — a command handed to the user to run with "!" runs in Git Bash; Windows paths in it use forward slashes (C:/...), never backslashes
metadata:
  type: feedback
---

On Windows, a command I give the user to run with `!` runs in the session's Git Bash, which eats unquoted backslashes. Write every Windows path in it with forward slashes (`C:/Users/<name>/...`), or `/c/Users/<name>/...` for Git Bash programs; `pwsh -File`, `node`, `git -C` all accept `C:/...`. Before handing the command over, read it once as bash would.

**Why:** bash turns `C:\tools\script.ps1` into `C:toolsscript.ps1`; the program refuses it, nothing runs, and the user loses a round trip.

**How to apply:** every `!` command and every command line in a report meant for `!`. No hook can catch this one: the command is the user's, not a tool call, so memory-guard never sees it. On macOS and Linux the rule does not apply.
