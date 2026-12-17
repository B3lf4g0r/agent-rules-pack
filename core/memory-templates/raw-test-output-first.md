---
name: raw-test-output-first
description: ALL projects — after any test or check run, show the exact command and its unprocessed output (out file, exit code) in a code block before any summary
metadata:
  type: feedback
---

**Raw output before the summary.** After a test or check run (pest, phpunit, artisan test, vitest, phpstan, vue-tsc, pint --test, shellcheck, the guard test runners, any `*test*.sh`), the reply shows first, in a code block:

- the exact command(s) as run;
- their unprocessed output: the out file whole, or its decisive part verbatim (summary line, every FAIL / error line), always with the `exit=` line.

Only after that comes my reading of it. Never "all green" or "36 OK" without the lines that say so.

**Why:** a summary is my interpretation; the user needs to see what the tool itself said, to catch a summary that does not match.

**How to apply:** keep running tests as the Testing rules say (`cmd > out.txt 2>&1; echo "exit=$?" >> out.txt`, then Read). The Stop hook `stop-check.js` sends a reply back once when the turn ran a test command and the reply has no code block.
