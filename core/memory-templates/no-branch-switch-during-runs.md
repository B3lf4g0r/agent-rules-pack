---
name: no-branch-switch-during-runs
description: "ALL projects — never git switch / checkout / stash / reset in a checkout while a background run (import, tests, build) reads its working tree"
metadata:
  type: feedback
---

Never change the working tree (`git switch`, `checkout`, `stash`, `reset`) of a checkout while a process started from it is still running in the background: a local import, a test run, a build.

**Why:** many runtimes load code lazily (PHP autoloads a class only when it is first used), so the run picks up whatever branch is on disk at that moment: code from two branches in one run, e.g. a fix loaded for the first step and missing for the next.

**How to apply:** before any branch change, check for running background tasks of this session that read the checkout; wait for them, or make the other commit with a separate `git worktree`. Related: [[long-runs-end-clean]].
