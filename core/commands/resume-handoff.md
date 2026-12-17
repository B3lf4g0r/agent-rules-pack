---
description: Resume from a handoff note: read it, check it against the real state, summarize, then wait
argument-hint: "[path to the handoff note]"
---

## Context

A session often starts from a handoff note written by /handoff or by hand (`handoff.md`, `HANDOFF.md`) in the project's `temp/`, or by a handoff plugin in its own folder (for example `~/.claude/handoffs/`). The note can be stale: what matters is the repo as it is now. Memory notes that apply: project-status-file, working-rules, write-down-what-the-user-did.

## Your task

Resume from: $ARGUMENTS

### Steps

1. Find the note. With a path, read that file. Without one, look in every place a handoff is written and take the newest of all by date:
   - the project's `temp/*/handoff*.md` and `temp/*/HANDOFF.md` (the /handoff command, or by hand);
   - a handoff plugin's folder, if one is in use (for example `~/.claude/handoffs/*.md`). Such notes may cover every project: take only one whose text names this project's folder.
   Say which note you took and where it was. If the plugin's folder cannot be read, stop and ask the user to add it (`/add-dir <folder>`); do not go on without it. If the newest note is a day or more older than the newest `temp/YYYY-MM-DD-*` work folder or than the last commits, stop and say so: the handoff is somewhere else or was not written. Never rebuild the state from files in its place.
2. Read in full: the note, `docs/STATUS.md` (or the project's status file), every file and memory note the note lists under "Read first", and the decision-log lines it names.
3. Check the note against the repo, read-only: `git -C <repo> status --short --branch`, `git -C <repo> log --oneline -10`, the branches it names. List every place where the note and the repo disagree ("the note says X, the repo shows Y").
4. When the note is older than the newest commits or than `docs/STATUS.md`, the day's sessions hold what the note lacks. Search the earlier session transcripts (a session-search skill, if one is installed) for the work's key words (the decision number, the script names, the user's words for "ran", "did", "merged") since the note's date, and read the work folder's own state note if it has one. What the user already said they did is state, not a question: it goes in the summary with its time and their words (memory note write-down-what-the-user-did).
5. Do not connect to any server, container or remote to verify; a check that needs one becomes a question for the user.
6. Reply with:
   - where the work stands, in three to five lines;
   - the disagreements from step 3, if any;
   - the next step from the note, as a proposal;
   - the skills the note lists under "Suggested skills", named next to the step that needs each (not called yet);
   - the open decisions, as questions, and only those that neither the files nor the transcripts of step 4 answer.
7. Then stop. No edit, commit, install, deploy or other state change in this reply: the user says go first.
