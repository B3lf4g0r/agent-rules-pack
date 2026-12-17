---
description: Find the TODO items, status notes and docs that fell behind the code, and propose the fixes as diffs
argument-hint: "[file or folder to limit the check]"
---

## Context

TODO lists, status notes and guides drift behind the code. This command finds where, from evidence (code and git history), not from memory.

## Your task

Check the project's docs against the code. Scope: $ARGUMENTS (empty = the whole set below).

### Steps

1. Find the project's set of living docs: `TODO.md`, `docs/STATUS.md` or the project's status file, the decision log, `CHANGELOG.md`, `README*`, `CLAUDE.md`, `.claude/rules/`, `docs/` guides. A file that calls itself history or a journal is read, never rewritten: only a new entry may be proposed.
2. For each file: when it last changed (`git -C <repo> log -1 --format=%cs -- <file>`) and what was committed since (`git -C <repo> log --since=<that date> --oneline`).
3. For each open TODO item and each "next step" in the status file, look for evidence that it is done: commits, code, tests, release notes. Classify: done (cite the commit or file:line), still open, or unclear (say what would settle it).
4. For the guides and CLAUDE.md: claims the code now contradicts (versions, paths, commands, counts, settings). Cite both sides as file:line.
5. Show one table (file, item or claim, finding, evidence), then the proposed changes as diffs grouped by file. Stop and wait.
6. After the yes: apply on a branch of its own, in the files' own language and style; uncommitted edits of the user in those files stay untouched. Commit, merge and push only when the user says so.

### Guardrails

- Every finding rests on something read in this session; "probably done" is "unclear".
- An item done only in part stays open, with the missing part named.
- A decision found while checking goes to the decision log only as a proposed line.
