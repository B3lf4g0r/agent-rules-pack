---
name: package-age-two-weeks
description: ALL projects — a new or raised package (Composer, npm, any registry) is proposed at the newest release at least two weeks old, checked with every new dependency it pulls, before the proposal and never after the install; a security fix that affects the project does not wait
metadata:
  type: feedback
---

**A package proposal names the newest release that is at least 14 days old** (today minus 14 days, `date` first), for the package and for every new dependency the install would pull.

**Security fixes do not wait**: a release that fixes a vulnerability affecting the project is proposed at once, whatever its age, naming the advisory and how it reaches the project (production code, or build / dev only, which sets the urgency). The new dependencies that release pulls still take the newest release at least two weeks old wherever one fits their range (pin it with the registry's override mechanism, e.g. npm `overrides` with the `"."` key for the package itself); the ones with no older fitting release are listed as named exceptions in the same proposal.

Any other younger release goes into the proposal only as a named exception with its reason (a needed feature), so the user decides it. A project rule that is stricter wins; a one-off exception the user granted once (e.g. a full update) is not a new default.

**Why:** a release a few days old has not yet been through the time in which broken or compromised versions are usually found and pulled. Checking the age after the install is too late: the young version is already in the lock file. A known vulnerability is the opposite risk, so its fix does not wait.

**How to apply:** before writing the proposal, read the release dates (Packagist `https://repo.packagist.org/p2/<vendor>/<name>.json` field `time`; npm `https://registry.npmjs.org/<name>` field `time`), including the dependencies a dry run shows (`composer require --dry-run`, `npm install --dry-run`); grep the project's decision log / plan for a package rule. The version constraint then pins that release in the project's own style (e.g. `~4.29.0`). See [[record-decisions]], [[think-before-acting]].
