---
name: diff-before-staging
description: ALL projects — before `git add <file>` on a file I edited, read `git diff <file>`; a hunk I did not write (the user's or a tool's) stays out of my commit
metadata:
  type: feedback
---

**Before staging a file I edited, read `git diff -- <file>`** and check every hunk is mine. Staging by name is not enough: the same file can carry an uncommitted change from the user or from a tool (some plugins append learned rules to `CLAUDE.md`). If there is a foreign hunk, keep it out of the commit (remove it from the working tree, stage, commit, put it back byte for byte, final newline included) and tell the user it is there.

**Why:** `git add <file>` sweeps every uncommitted change in that file into my commit, including work that is not mine and was never reviewed for it.

**How to apply:** at every commit, after `git add`, compare `git diff --cached --stat` with what I changed; a count that does not match means stop and look.
