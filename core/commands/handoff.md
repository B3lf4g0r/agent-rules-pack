---
description: Write the handoff note for a new session and bring docs/STATUS.md up to date
argument-hint: "[topic]"
---

## Context

A finished stage of work often ends with a new session. This command writes the note that session starts from, so it needs nothing else. Memory notes that apply: project-status-file, record-decisions.

## Your task

Write the handoff note for: $ARGUMENTS (when empty, name the topic after the work of this session).

### Steps

1. Run `date '+%Y-%m-%d %H:%M %A'`. Use only that for every date, weekday and time you write.
2. Collect the state from evidence, not from memory of the session:
   - `git -C <repo> status --short --branch`, `git -C <repo> log --oneline -10`, and unmerged branches (`git -C <repo> branch --no-merged`).
   - Uncommitted files: say which are mine from this session and which the user changed (leave theirs alone, name them).
   - Anything still running (background commands, test containers, dev servers, browser tabs I opened): stop what is mine and still running, and list what stays up and why. A run counts as finished only when its processes are gone.
   - CI, deploys, remote state: write only what was checked in this session, with the command or run id; otherwise write "not checked".
3. Write `temp/YYYY-MM-DD-<topic>/handoff.md` in the project (create the folder; `temp/` is the project's own). Sections, short:
   - **Goal**: what the work is for, one or two lines.
   - **Done**: commits with short hashes, releases/deploys with versions, each verified.
   - **State now**: branch, uncommitted work, what runs where.
   - **Next steps**: plain `- ` bullets; `- [ ]` only when the project keeps finished steps in the list (memory note project-status-file); the first item concrete enough to start without questions.
   - **Open decisions**: only real ones. Before listing one, grep the decision log, plan, STATUS.md and memory: a decided question is not open.
   - **Read first**: the files and memory notes the next step depends on, as paths.
   - **Rules that bite here**: the memory notes or CLAUDE.md rules the next step can break (by name).
   - **Suggested skills**: the skills or slash commands the next session should call, each with the step it serves (e.g. `/release` for the tag, a debugging skill for a failing test). Leave the section out when none applies.
4. Do not repeat what another file already holds (spec, plan, decision log, TODO, commits, diffs, CI logs): name it by path, short hash or run id, with one line on why it matters.
5. Update `docs/STATUS.md` (or the project's own status file, if it has one instead): remove what was done (tick it only where finished steps stay in the list), set the next steps, remove answered questions. State only, keep it one screen.
6. A decision the user made in this session that is not yet in the decision log: propose its line (record-decisions). Do not write it without a yes.
7. Never copy a secret, key, token or password: write `[hidden]`.
8. Do not commit unless the user asked in this session; say what is uncommitted and on which branch.

### Final message

The absolute path of the note, a three-line summary, and the line to start the next session with: `/resume-handoff <path>`.
