---
name: idempotent-operations
description: ALL projects — an import, refresh, data migration, cron job, provisioning / deploy step or fix-up script must be safe to run twice and to rerun after a crash; the proposal answers the three rerun questions
metadata:
  type: feedback
---

Any operation that may run more than once (an importer, a refresh from production data, a migration that moves data, a cron job, a provisioning or deploy step, a fix-up script in `temp/`) is designed to be rerun. Its proposal answers three questions:

1. **Run twice in a row: does the second run change anything?** It must not. No duplicate rows, no second email or invoice, no doubled counter, no config line appended twice.
2. **Crashed at any step: does the next run finish the job?** Walk the steps. After each one, say what state is left and whether a rerun continues from there or trips over it (a half-created table, a lock file, a log deleted but not reloaded).
3. **Does it reach the same end state whatever it starts from?** If the answer is "it depends on what an earlier run left", add a reconciliation step (match on natural keys, upsert, a dedupe pass) instead of a precondition someone must remember. Ids generated at run time (ULIDs, auto-increment) are never the match key across runs.

When an external system offers no idempotency key (an invoicing API, a mail send), say so in the proposal and choose "no automatic retry: report and let the user decide" over a retry that may act twice.

The test for such an operation runs it twice on the same data and compares counts.

**Why:** these operations do get rerun (after a crash, a timeout, a second refresh), and an importer that matches on ids generated at run time imports the same rows twice. A retry against an API without an idempotency key can issue a second invoice or mail.

**How to apply:** the three answers go into the proposal; the rerun test goes into the plan. Related: [[long-runs-end-clean]], [[think-before-acting]].
