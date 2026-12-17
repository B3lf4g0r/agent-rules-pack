---
name: verify-before-unverified
description: ALL projects — "unverified" only for what cannot be checked without a state change or the user's yes; read-only checks run before the report; a failing check is suspected first; comparisons go in a script with a baseline; inconclusive is not a pass
metadata:
  type: feedback
---

Before writing "unverified", "not run yet" or "checked after the yes" in a report or proposal, ask: **can I check this now without changing state outside the task folder and without an approval?** If yes, check it first and write the result instead.

- Read-only checks count: feeding a hook its JSON input without running the command, running a test or harness against a copy, a `--dry-run`, a grep, a script in the task folder that only reads.
- "Unverified" stays only for what needs a state change (an edit to a live file, a commit, a service, a remote) or the user's decision. Name what it would take to check it.
- A stated expected result (a verdict, an exit code, a test outcome) is a claim: it is either observed in this session or marked as an assumption with the reason it was not observed.

**When a check fails or surprises, suspect the check first:** the detection, the fixture, the selector, the observation path (a cached page, an old build, the wrong host), then the system. A test's own detection is wrong surprisingly often.

**A comparison that may run again goes into a script** in the task's `temp/YYYY-MM-DD-<topic>/` folder, and its output file is the evidence. Capture the baseline before the change, so the result reads old value against new value.

**A check ends verified, not verified, or inconclusive.** Inconclusive is reported as inconclusive, never counted as a pass.

**Why:** expected results written down without running the read-only check that would have shown them hide wrong cases; a run done at once finds them. Read-only runs need no approval, so "after the yes" is no reason to skip them.

**How to apply:** before sending a report, grep it for "unverified", "not run", "after the yes" (and their equivalents in the user's language) and check each line against the question above. Related: [[working-rules]], [[think-before-acting]], [[raw-test-output-first]].
