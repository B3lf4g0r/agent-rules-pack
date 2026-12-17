---
name: weekday-from-date-command
description: ALL projects — a weekday next to a date, and a time of day written as "now" (a doc's "updated at", a log line), come from `date` run in the same turn, never from my head
metadata:
  type: feedback
---

A weekday paired with a date, and the current time written anywhere, come from the `date` command run in the same turn.

**Why:** a wrong weekday next to a date makes the user's answer ambiguous (did they mean the day or the date?), and a guessed time makes a record lie about when it was written, sometimes claiming a moment that has not come yet. The rule "run `date` before writing any date" is skipped most easily when the date sits inside a question option, or the time feels like "only minutes".

**How to apply:** before any question, option or text that pairs a weekday with a date, run `date -d YYYY-MM-DD +%A` (GNU / Git Bash; on macOS `date -j -f %Y-%m-%d YYYY-MM-DD +%A`) for each date in the same turn. Before writing the current time anywhere (a status file, a journal line, a note's "updated at"), run `date "+%Y-%m-%d %H:%M"` in the same turn and copy its output; never round it forward. Related: [[working-rules]].
