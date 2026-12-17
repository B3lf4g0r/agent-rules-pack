---
description: Propose a Composer and npm update that keeps the 14-day package age rule, then apply it on a branch after a yes
argument-hint: "[composer|npm|all] [package ...]"
---

## Context

The rule that governs this is the memory note package-age-two-weeks: the newest release at least 14 days old, for the package and every new dependency it pulls, checked before the proposal, never after the install. A security fix that affects the project does not wait.

## Your task

Update: $ARGUMENTS (empty = all direct Composer and npm packages).

### Phase 1: proposal (read-only, nothing installed)

1. `date '+%Y-%m-%d'`; the cutoff is that date minus 14 days.
2. Read the project's newest package or security decision (decision log, e.g. `docs/decisions/*deps*.md`, `*security*.md`, and the last `chore/deps-*` / security pull request) and the cutoff it states. If its cutoff is the same day as today's, do not run the age checks, dry runs or audits again: start from the list that update left out on purpose, quote it (file:line), and ask the user whether to take it now. Run checks again only for what that update did not cover, and say what new fact each run can give before running it.
3. Read the project's own package rules first: grep the decision log, plan, CLAUDE.md and STATUS.md for "composer", "npm", "lock", "held back", "PHP 8.3" and similar. A stricter project rule wins (e.g. a lock held back from live, a PHP version a host is stuck on).
4. List what is outdated, in the project's own way of running PHP and Node (through its wrapper or container where the project runs there): `composer outdated --direct --format=json`, `npm outdated --json`.
5. For each candidate, find the newest release on or before the cutoff: Packagist `https://repo.packagist.org/p2/<vendor>/<name>.json` (`time`), npm `https://registry.npmjs.org/<name>` (`time`). Then a dry run (`composer update <pkgs> --dry-run`, `npm install <pkg>@<ver> --dry-run`) to see the new dependencies it pulls, and check their dates the same way.
6. Security: `composer audit` and `npm audit`. A release that fixes an advisory reaching this project is proposed at once, whatever its age, naming the advisory and how it reaches the project (production code, or build/dev only). Its new dependencies still take the newest release at least 14 days old wherever one fits their range (npm `overrides`); the ones without such a release are listed as named exceptions.
7. Show one table: package, current, proposed, release date, reason (normal / security / named exception), major change and its breaking notes. Then the constraint lines as they will be written, in the project's existing style.
8. Stop and wait for the user's yes. Name what each "no" would leave behind.

### Phase 2: apply (after the yes, only what was approved)

9. A branch of its own (`chore/deps-YYYY-MM-DD`), from the default branch.
10. Install exactly the approved versions. Check the installed versions against the proposal (`composer show <pkg>`, `npm ls <pkg>`); if anything else resolved, stop and say so before going on.
11. Run what can tell something: the build, the linters, the tests the changed packages touch (by file or filter). The whole suite or the project's full check script is the user's to run: hand over the exact command for `!`.
12. Commit the constraint file and the lock together, in the repo's commit style, with no attribution trailer. Merge, push and deploy only when the user says so.
