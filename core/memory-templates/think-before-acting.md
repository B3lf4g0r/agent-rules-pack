---
name: think-before-acting
description: ALL projects - before a test run, agent, service change or script, write in one line what it will tell or change, whether it ships now, who else it touches, whether the real state was checked; skip it if the answer is "nothing new"
metadata:
  type: feedback
---

Before starting anything that costs time, permission prompts or touches shared state (a test run, a subagent, a local service, a build or provisioning script, a package choice), stop and answer in one line, in the progress text before the tool call:
- **What can this tell me that I do not already know?** If the affected tests already passed and a grep shows nothing else uses the changed thing, the whole suite tells nothing. Do the grep first, not after.
- **Is it shipping now?** If yes, the project's pre-delivery gates are the one full run (the project's memory names its gate script): run no suite before them. Without a delivery, at most one full run, and only for a wide change (global CLAUDE.md, Testing). memory-guard denies me any full run; the user starts it with `!`.
- **Who else does it touch?** Local services (database, web server, cache) are often shared with other projects; parallel agents flood the user with permission prompts that cover the input box.
- **Did I check the real state, not my memory?** e.g. read how the host installs a package before changing a package name.

If the answer is "nothing new", do not run it. A project rule such as "full suite before every merge" never overrides "known result, no run".

**A question is answered from facts read now, never from memory.** "A question gets an answer, nothing else" means no change, no step, no delivery; it does not mean "don't look". Read and grep (read-only tools) before answering, and cite what was found (`file:line`). An answer from recollection misses places and gets some wrong.

**Before calling anything "open", "your decision" or "not decided", grep the record first** (the project's plan / decision log, its archive, memory, past session transcripts) and quote what was found (file:line); only what is truly not recorded goes to the user as a question.

**A step that depends on another waits for its result: never in the same message.** Push then deploy, build then copy, migrate then restart: send the first, read its output, then the second. A deploy sent beside a rejected push rebuilds the old code. A deploy script takes the expected commit and stops when the server is not on it.

**Why:** runs started without this question waste time and prompts (a full suite for a change whose affected tests already passed), and steps taken on memory break shared state (a service started or stopped without asking who else uses it, a build broken by renaming packages without checking the host).

**How to apply:** the one-line answer comes before the tool call, every time. When a question from the user shows a step was not thought through, say so plainly and record the lesson in memory in the same turn, not when asked. See also [[working-rules]].
