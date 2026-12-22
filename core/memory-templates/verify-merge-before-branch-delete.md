---
name: verify-merge-before-branch-delete
description: ALL projects — "it's merged" is checked on the remote (fetch, PR state, origin/main contains the branch) before any local branch is deleted; a `git branch -d` warning "not yet merged to HEAD" stops the step
metadata:
  type: feedback
---

**Before deleting a branch after the user says the PR is merged, check it on the remote first:** `git fetch --prune origin`, then the default branch on the remote must contain the branch's last commit (`git branch -r --merged origin/<main>` lists it, or `bash ~/.claude/ops/git-identity.sh gh <repo> pr view <n> --json state,mergedAt` says `MERGED`). Only then fast-forward the local default branch and run `git branch -d`.

If `git branch -d` warns "deleting branch … that has been merged to refs/remotes/origin/…, but not yet merged to HEAD", the merge is not on the default branch yet: stop, restore the branch if it was deleted (`git switch <branch>` from the remote copy), and tell the user what the remote shows.

**Why:** a merge the user started may not have gone through (the PR is still open); a cleanup run on that claim deletes the branch while its work is not on main.

**How to apply:** use the `after-merge` skill: its script checks the PR's state on GitHub before it changes anything, and deletes a branch only when its tip is the PR's final commit. By hand (no `gh`, a repo off GitHub), split the cleanup: first the fetch + merge check as its own command, read the result, then switch, fast-forward and delete. Never chain `branch -d` after a fetch in the same command.
