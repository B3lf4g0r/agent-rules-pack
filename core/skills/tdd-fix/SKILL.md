---
name: tdd-fix
description: "Bug fix with a regression test first. Use when the user asks for TDD, a failing test or a regression test, or when an existing test file already covers the broken code path and one more case there is cheap. Skip when the test path is unclear, slow, needs new fixtures or services, or was not asked for."
---

# Bug fix, test first

When a bug has a clear, cheap test path, make the broken behaviour executable before changing production code: one focused test that fails before the fix and passes after it.

A test is cheap when an existing test file already exercises the code path and the new case needs no new harness, service, container or large fixture. Anything else is not cheap. Then skip the new test and say why (see "When a failing test is not worth it").

A project rule wins over this skill. When a project's rules file asks for tests first on every task, write the test even when it is not cheap. When a project names its own test command, use that command.

## Put the test in the proposal

The fix is proposed before any edit (global rules file, "Propose, then wait"). The proposal names:

- the test file, the case it adds, and the public seam it tests at (a route, a controller action, a job, a console command, a component), with one line on what the case catches and what it misses;
- the exact command that runs the case, and the failure expected before the fix;
- or, when no test is worth it, the reason and the closest check used instead.

## Steps after the yes

1. **Write the failing test.** Write the smallest case that would have caught the bug. It encodes the intended behaviour, not the current code: assert on the response, the stored row or the rendered output, not on a mock of an internal class.
2. **Run only that test and watch it fail** for the expected reason. Run it the way the global and project rules say: by file or `--filter`, in the environment the project names for tests, with the full output and the exit code sent to a file in `temp/`. Examples: `php artisan test --filter=<TestName>`, `vendor/bin/pest tests/Feature/<File>.php`. If it passes, or fails for another reason (a typo, a missing factory), fix the test before you touch the code.
3. **Fix the bug.** Make the smallest production change that gives the intended behaviour and keeps the nearby contracts.
4. **Run the same test again** and see it pass.
5. **Run the affected tests**: the tests of the touched area plus what a grep shows uses the changed code, by file or filter. Never the whole suite. When the change is wide, say so in one line and hand the user the exact command for `!`.

## When a failing test is not worth it

Do not skip the step silently. Before the fix, say in one line why a failing test is impossible or not worth its cost. Then use the closest executable check: a tinker or console command, a script in `temp/`, a log line, the page opened in the browser, a type check such as `vue-tsc`, the build.

Prefer no new test over a bad test. A bad test mostly tests mocks, mirrors the implementation, depends on timing or global state, needs a service or a container for a small fix, or would be deleted right after it proved the fix.

## Guardrails

- Never change a test to match a wrong implementation.
- Never weaken an assertion, or skip or delete a test, without naming it in the proposal and getting a yes.
- Keep the test on the bug. No fixture churn, no coverage drive.
- If the bug is flaky, make the test deterministic (frozen time, a fixed seed) and say what it locks down.
- If the bug shows a whole class of failures, land the focused test first, then propose the sibling cases.

## Report

Show the evidence, not only the outcome. Raw output comes first: the exact command and its unprocessed output, with `exit=` (memory note raw-test-output-first). Then:

- the failing-before test and the failure it gave;
- the passing-after run and the affected tests that ran;
- or, without failing-before evidence, the reason and the check used instead.
