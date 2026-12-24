---
description: Run an audit or tuning task under standing ground rules (backup, propose diffs, no transcripts in context, report.md, no commits)
argument-hint: "<task description>"
---

## Ground rules for this task

- Read first, propose, then wait. Show every change as a diff grouped by file and apply only the diffs I approve. Nothing outside ./<task>/ changes without my yes.
- Before editing any file, copy the original to ./<task>/backup/ keeping its full path.
- Never copy a secret, key, token or password into any output: write [hidden].
- Do not read transcripts (~/.claude/projects/*/*.jsonl) into context: write scripts in ./<task>/scripts/ that count and extract, read only their samples. Use haiku-worker subagents for bulk reading.
- A pattern I mine from history becomes a proposed rule only when it shows up in at least two separate slices (different weeks, sessions or projects); a lone hit is reported as a lone hit. This does not apply to the user's own corrections, which are saved at once.
- No commits. End with ./<task>/report.md: what changed, what was skipped, why.

## How to apply them

- `./<task>/` is a new folder in the current directory named `YYYY-MM-DD-<topic>` (date from `date`), unless the task names its own folder.
- Every subagent brief repeats these rules plus: no `cd`, absolute paths, Read/Grep/Glob, single `git -C` commands, no `&&`/`;`/pipe chains. Warn me before launching parallel agents: they bring permission prompts.
- Reply in the user's language; the report's prose in that language too, quotes and code as they are.
- Every finding in the report says how it is known: **read** (a quoted `file:line` or output that says it), **supported** (several sources point the same way, all cited), **inferred** (my reading, written with "likely" / "appears", the chain of reasoning shown) or **not found** (what was searched, where, with which pattern). "Because", "was designed to" and "fixes" only next to a citation. The code itself is not evidence of why it was written.
- When the task says "show X first and wait", stop there.
- History work starts from `node ~/.claude/ops/extract-history.js ~/.claude/projects ./<task>/history` (redacted prompts per project, summary.md); add scripts in ./<task>/scripts/ only for what it lacks.
- When the task asks what the user wants: write `user-map.md` with focus areas, asks and standing rules, each with dated quotes and its session count; lone hits marked.

## The task

$ARGUMENTS
