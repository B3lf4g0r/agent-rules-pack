---
name: no-claude-in-git-commands
description: ALL projects — commit/merge/tag commands must not contain "claude" anywhere (message, CLAUDE.md, branch name, .claude path); memory-guard denies them
metadata:
  type: feedback
---

memory-guard denies a `git commit` / `git merge` / `git tag` command whose text contains "claude" in any form: a message naming `CLAUDE.md`, a branch such as `docs/claude-md-conflicts`, or a `-C` path under `.claude/worktrees/`.

**Why:** the global rule "no Claude mention in messages" covers file names and branch names too, and the guard matches the whole command text.

**How to apply:** while drafting a commit or merge, write "the agent rules file" / "the project notes" for `CLAUDE.md`. Never name a branch with "claude"; to merge one that exists, merge by its commit hash. A commit inside a worktree under `.claude/worktrees/` cannot run from my shell: say so in the proposal and hand the user the exact command for `!`, or propose another way. See [[working-rules]].
