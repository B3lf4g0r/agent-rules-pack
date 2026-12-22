---
name: record-decisions
description: ALL projects — every choice the user makes between options is a decision: write it into the project's decision log in the same change that applies it; check the log before calling anything open
metadata:
  type: feedback
---

**Every choice the user makes between options is a decision**, whether or not it looks important: an answer to "a or b?", "native or subagent", "leave it as is for now", "stays X until the cutover", a yes to one of several proposals. It goes into the project's decision log (one line: topic keywords — what was decided, and the rejected option with its reason when given — date, who — where the detail is, file:line) **in the same change that applies it**, never later. A project without a log gets one (`decisions.md` at its root) the first time a decision is taken.

**Before calling anything "open", "your decision" or "not decided"**, grep the log and the project's plan / memory first and quote what was found (file:line); only what is truly not recorded goes to the user as a question.

**Why:** decisions scattered over plan tables, appendices, archives and memory get presented to the user again as open questions, sometimes weeks after they were signed off; nothing puts them in front of the model when it answers unless there is one register.

**How to apply:** the project's memory names where its log lives and any check script for it. Cite plan sections by stable anchors (`plan.md § F21`), other files as `file:line`. The hook `~/.claude/hooks/decision-lookup.php`, registered for every project in the user settings, brings matching log lines to the model automatically; when the log is not in one of its default places (`docs/decisions.md`, `decisions.md`, `docs/decisions/*.md`, `docs/adr/*.md`), name it in the repo's `.claude/decision-sources.json`: `{ "sources": ["<path>"] }`. Do not register the hook again in a repo. See [[think-before-acting]].
