---
name: pr-only-to-main
description: ALL projects — work reaches main / master / production only through a pull request a human merges; I push the work branch and open the PR, never merge or push a protected branch; 3 of my branches waiting on origin → no new branch (hooks enforce)
metadata:
  type: feedback
---

**A protected branch changes only through a pull request a human merges.** The agent never merges into a protected branch. Protected: `main`, `master`, `production` and the branch `origin/HEAD` names.

1. Work on a branch, commit there, push the branch (`git push -u origin <branch>`).
2. Open the PR with `bash ~/.claude/ops/git-identity.sh gh <repo> pr create` (it uses the account the repo sets) without `--base`, so it targets the default branch, and say it is ready, with its link. Never stack a PR on another work branch: when it is merged, it lands in that branch, not in main. Two dependent changes are two PRs to main, the second opened after the first is merged. A human merges it; `gh pr merge` is denied to me.
3. When the user says it is merged: the `after-merge` skill (`~/.claude/ops/after-merge.sh`) checks the PR on GitHub, fast-forwards its base branch and deletes the local branch only when nothing is lost (memory note verify-merge-before-branch-delete). Branches on origin are not deleted from here; GitHub's **Automatically delete head branches** setting removes them, and until then a squash-merged one counts toward the pace limit below.
4. A deploy or release runs from what the remote's protected branch holds after the merge, never from a local merge.

**Never:** a merge into a protected branch in the terminal (`--no-ff` or not), a commit on it, a push to it, a non-ff `git pull` on it. Keep a work branch current by merging the protected branch *into* the work branch.

**Pace:** while 3 of my branches on `origin` wait for a merge (not contained in a protected branch on `origin`, as of the last fetch), I start no new branch and say so. After some are merged or closed, `git fetch --prune origin` and go on. A rejected PR's branch keeps counting until it is deleted on `origin`.

**Why:** a pull request is the one place where a human sees the whole change before it reaches the main branch; a local merge or push skips that review. The pace limit keeps unreviewed work from piling up. Where a repo is not on GitHub, push the branch and hand the user the PR link git prints. `!` pushes carry `CLAUDECODE`, so the hooks refuse them too; the user pushes from their own terminal when they must.

**How to apply:** the git hooks in `~/.claude/git-hooks` (`pre-commit`, `pre-merge-commit`, `pre-push`, `reference-transaction`) enforce it for shells with `CLAUDECODE`; memory-guard denies `CLAUDECODE` overrides, `GIT_CONFIG_*`, `--no-verify`, `gh pr merge` and GitHub writes through `gh api`. A refusal is reported as it is; never look for a way past it. Related: [[verify-merge-before-branch-delete]], [[working-rules]].
