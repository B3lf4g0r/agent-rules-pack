---
name: deliver
description: Deliver the main branch to the project's environments, optionally after a dependency update - checks, release commit, staging, live, browser check, notes, push. Started only by the user with /deliver.
argument-hint: "[deps] [what is delivered] [staging|live|both]"
disable-model-invocation: true
---

## Context

This skill only orders the steps. What each step does in this project comes from the project itself; read the matching part before each step, never from memory:

- `CLAUDE.md` (deploy / release / environments sections), `docs/STATUS.md`, and any `docs/deployment*.md` or other deploy steps the project keeps in `docs/`.
- The project's memory notes on release and deploy.
- A project-level `deliver` command or skill (for example `.claude/commands/deliver.md` in the project) holds that project's exact steps and wins over this generic order.

If the project documents no deploy procedure, stop after step 4 and ask the user how this project is delivered; save the answer as a project memory note.

Calling this skill is the user's request to reach the environments the project documents, for this delivery only. It is started only by the user (`disable-model-invocation`): a delivery pushes and reaches servers, so the go-ahead must be the user's, not the agent's. If the project says deploy is the user's to run (no access, manual upload), hand over the exact commands instead.

## Your task

Deliver: $ARGUMENTS (target empty = every environment the project has, staging first).

### Steps

0. **Dependencies** (only with `deps`): follow `/update-deps` (14-day rule, proposal, the user's yes, applied on its own branch), then continue from step 2 on that branch.
1. **Ready**: the change committed on its branch or merged into the main branch; `git -C <project> status --short --branch` (nothing of mine uncommitted; the user's edits named and left alone); no test run or script still running before any branch switch. `bash ~/.claude/ops/git-identity.sh check <project>`: a stop there stops the delivery; hand the user the fix it prints.
2. **Local checks**: the project's own pre-push checks (its CLAUDE.md lists them), affected tests only. The full suite is the user's: hand the exact command for `!`. A check already green on the same code is not rerun.
3. **Release**: the project's release convention (CHANGELOG, version, release commit) on the branch, before push or PR.
4. **SQL / migrations**: if the project applies schema changes by hand on an environment, hand the SQL to the user and wait until the user confirms it ran before code reaches it; write that confirmation down (memory note write-down-what-the-user-did).
5. **Staging**, if the project has one: its documented procedure, its scripts; stop on any REFUSED / NOT OK.
6. **Gates**: security or full-suite gates the project names are the user's to run before live.
7. **Live**: its documented procedure (scripts, `git pull` + release script, upload). Never run a cache or build step the project forbids (for example Laravel `config:cache`).
8. **Browser check**: open the changed pages on the environment in a browser (a browser automation tool when one is available); say what was seen. Skip it when no web UI changed, and say so.
9. **Notes**: whatever the project keeps (release notes, delivery log, CHANGELOG, `docs/STATUS.md`, TODO).
10. **Push / PR** only when the user says; every `gh` command as `bash ~/.claude/ops/git-identity.sh gh <project> <args>`.

### Guardrails

- Never `migrate:fresh` or `db:wipe`; never upload or overwrite `.env*`; never print a credential.
- A failed step stops the delivery: report it with its output; no retry with changed steps without the user's yes.
- Staging first, always, unless the user names live alone.
- Commit and PR messages: no attribution, no Claude/Anthropic mention.
