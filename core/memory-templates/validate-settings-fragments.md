---
name: validate-settings-fragments
description: ALL projects — a settings.json fragment handed to the user is checked as valid JSON in place first; a broken settings.json silently drops every hook in it
metadata:
  type: feedback
---

Before handing the user a fragment to paste into `~/.claude/settings.json` (or any settings file), show it as it must sit in the file (no trailing comma after the last entry of an object or array) and, after they pasted it, check the file with `node -e "JSON.parse(require('fs').readFileSync(require('os').homedir()+'/.claude/settings.json','utf8'))"` (prints nothing secret) before calling the hooks active; then prove a hook fires with one live tool call.

**Why:** Claude Code ignores a settings file that does not parse, without a word, so every hook in it is off while it looks installed. A trailing comma after a pasted last key is enough.

**How to apply:** `/hooks` lists `[User]` entries only when the file parses; none listed = check the JSON first.
