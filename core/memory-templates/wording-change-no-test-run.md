---
name: wording-change-no-test-run
description: ALL projects — a change that only swaps words in user-visible text (labels, help text, log lines, docs) runs no tests and no local checks; grep for the old string in tests first, and only a hit decides a run of that one test
metadata:
  type: feedback
---

A change that only swaps words in a text (a UI label or help text, a translation string, an activity-log line, docs) **runs no test suite and no local check script**.

1. Grep the old wording in the tests (`tests/`, `*.test.js`). No hit → no run at all; say so in one line ("text only, no test reads it").
2. A hit → change that assertion with the text and run only that one test file.
3. Lint (Pint / ESLint) only if a code file changed and only on that file, and only when the edit could break syntax (quotes, braces). Swapping one word inside a string needs none.

**Why:** a full run of build, tests and static analysis for one changed word costs minutes and tells nothing when a grep has already shown that no test reads the string. It also breaks the global rule "Run tests only when they can tell something".

**How to apply:** before any test or check command, ask "could this edit change what a test sees?" Wording inside a string, with no test that names it: no. Related: [[think-before-acting]].
