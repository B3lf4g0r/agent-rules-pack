---
name: after-merge
description: Cleanup after the user merged a pull request on GitHub - checks the PR is merged, fast-forwards its base branch, deletes the local work branch only when nothing is lost, notes the state. Use when the user reports a merge as done ("am făcut merge", "am facut merge la #12", "am făcut merge la ambele", "merged", "I merged it", "gata, e merged") or types /after-merge. Not when a merge is asked for, planned or questioned ("fă merge", "o să fac merge", "ai făcut merge?", "merge-ul are conflicte", git merge into a work branch).
argument-hint: "[PR number ...]"
---

# After merge

The user merged one or more pull requests on GitHub. Bring the local repo up to date and tidy, report in a few lines, and go on with the next step only if it was already agreed.

## 1. Write down what the user said

The first tool call writes it (memory note write-down-what-the-user-did): the time from `date`, the user's words quoted, the PR numbers. The place is `temp/<the work's folder>/state.md` (the folder of this PR's work, or `temp/YYYY-MM-DD-<branch>/` when there is none). Not `docs/STATUS.md` on the base branch, where no commit is allowed, and never a PR that holds only STATUS.md (memory note project-status-file): these lines reach STATUS.md with the next work branch.

## 2. Check

- **PR numbers**: those in `$ARGUMENTS`, else the PRs this session opened that the user's words point to ("ambele" = both of them). With none known, give no number: the script takes the PR of the current branch.
- **No run of mine reads this checkout**: no test, build, import or deploy of this session still running in the background (memory note no-branch-switch-during-runs). If one runs, wait for it; the script only sees runs that git or `/proc` shows.

## 3. Run the script

```
bash ~/.claude/ops/after-merge.sh <repo> [PR ...]
```

`<repo>` is the absolute path of the checkout. Add `--dry-run` to see the steps without changes. Read the whole output; the last line is `RESULT: OK` or `STOP: <reason>`.

- The script reads GitHub with the account the repo sets (`agent.ghUser`), through `ops/git-identity.sh`. Any other `gh` command here goes the same way: `bash ~/.claude/ops/git-identity.sh gh <repo> <args>`.
- `STOP`: nothing was changed after the reason it names. Report the reason and the next step it implies (commit the changes, wait for the run, give the PR number). Never work around it: no stash, reset, clean or retry with other options.
- `FORCE_DELETE: <branch> <sha>`: a squash or rebase merge; the script checked the branch tip is exactly the PR's final commit. Run `git -C <repo> branch -D <branch>` as its own command (memory-guard asks at that moment); never in the same command as anything else.
- A kept branch (extra commits, a worktree, an open PR on it) stays: report why.
- Remote branches are never deleted here. A line that `origin/<branch>` still counts toward the pace limit goes into the reply, with the GitHub setting **Automatically delete head branches** as the fix.

## 4. Reply in at most 4 lines

What went in (PR numbers, base branch), the branch and commit now checked out, what was deleted or kept, and CI only when it failed or did not finish. Add the result to the same `state.md`.

## 5. Next step

- A next step already agreed with the user (in this session, the plan or `docs/STATUS.md`): carry on with it.
- Otherwise: propose one step, and wait.
- Never deploy, release or push on my own. When the same message also asked for the delivery: `/deliver` is the user's to start (`disable-model-invocation`, memory note update-deps-then-deliver), so hand over the exact `/deliver …` line; a project-level deploy command runs only under that project's own rules.

## Design choices

- The force delete stays out of the script: memory-guard reads the text of every script a command runs, so a force delete inside it would ask on every run, the dry run included. Revisit if memory-guard can tell a script's command from its text.
- PRs into different base branches stop the script, so each run ends on one known branch. Revisit if main + production pairs become common.
- A local branch behind the PR's final commit (GitHub's "Update branch") is kept: only an exact match is deleted. Revisit if it shows up often.
- The skill starts from its description, not from a prompt hook: a word regex would also fire on questions such as "ai făcut merge?".
- Busy runs are found through git's own state and `/proc` (Linux, WSL, Git Bash's own processes); Windows command lines are not scanned, since a Windows `php artisan test` does not show the repo path and the check would only look safe.
