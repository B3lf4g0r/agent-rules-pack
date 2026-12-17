---
name: long-runs-end-clean
description: ALL projects - a run is finished only when its process is gone, not when its result file is written; after every long run check the task closed and nothing of it is left (workers, servers, DB sessions), report what was found
metadata:
  type: feedback
---

A test run, gate, build or harness is **finished when its processes are gone**, not when its output file has an `exit=` line. After every long run (a suite, a gate, `php -S`, a worker, a parallel run, anything in a VM or container):

1. Check the run's task actually closed (the background-tasks list, or the tool call returned and the process list shows none of it).
2. If something stays: list it (`ps -eo pid,ppid,etime,stat,cmd --forest` on Linux / macOS; `Get-CimInstance Win32_Process` on Windows), identify only the processes of that run, stop those, say what was stopped. Never stop a shared service (database, web server, Redis, PHP-FPM).
3. A script that starts a server or workers stops them itself at the end (the `STARTED=$!` … `kill` pattern), also on failure (`trap`).

What a leftover process can do (why it matters):
- **DB locks**: an open transaction or connection holds row / metadata locks; the next migration, `ALTER TABLE` or test run on the same database waits forever or times out; parallel test workers hold their `*_test_N` databases.
- **Ports and stale code**: a `php -S` / `artisan serve` / queue worker left running keeps its port (the next start fails or talks to the old one) and serves or runs the code as it was when it started.
- **Side effects**: a worker left running keeps taking jobs (mails, calendar, external APIs) from the local queue.
- **Files**: on Windows an open handle locks files (edits, deletes, `composer install` / `npm install` fail); lock files in `/tmp` make the next run think one is still going.
- **Shared resources**: it eats CPU / memory the other projects' runs need, and keeps a VM from stopping when idle.

**Why:** a result file with its `exit=` line looks like the end of a run, while the run's processes can still be alive and holding locks, ports or a queue.

**How to apply:** after the run, before the report: is the task closed and nothing of it left? Name what was found in the report only if something was left or stopped. See also [[think-before-acting]], [[working-rules]].
