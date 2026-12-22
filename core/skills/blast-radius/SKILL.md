---
name: blast-radius
description: Find what a change can break outside its diff before it ships, and prove the one fact it is safe because of by running real code. Started only by the user with /blast-radius.
disable-model-invocation: true
---

# Blast radius

Find what a change breaks somewhere else, before it ships. Listing the callers is not the job: a grep does that in a second. The job is the breakage a grep does not show.

This is a read-only investigation. The only file it may create is a proof script in the task's `temp/YYYY-MM-DD-<topic>/` folder. It changes no code, runs no full test suite, touches no shared service and sends no request to production (global rules file, sections Testing and Remote environments). A fix it finds is proposed, not made.

## Do not trust your own write-up

A write-up that sounds right reads the same whether it is true or not. Find the one or two facts the change's safety depends on and prove them by running code.

For each such fact, get it as far down this ladder as is cheap, and say where it stopped:

1. Said so. Worth nothing on its own.
2. Pointed at the line: a real `file:line`, or the library's own source at the version in the lock file.
3. Walked the failure step by step and showed it does not reach.
4. Ran it: a script or test that calls the real code and fails loudly if the fact is wrong.
5. Reproduced it in the running app (local or staging only, unless the user asks for production at that moment).

A fact that did not reach step 4 is written as unproven, never as settled.

## Steps

1. **Read the change**: the diff, the symbols it adds, changes and deletes, and what now behaves differently, including what the diff does not spell out. History through read-only `git log -L`, `git log -S`, `git blame`, `bash ~/.claude/ops/git-identity.sh gh <repo> pr view <n>`.
2. **Find the one fact it is safe because of.** Most scary-looking changes are safe because of a single fact ("this only clears entries nothing reads any more"). If it holds, most risks fall at once. Spend the time here.
3. **Look where grep stops**:
   - the library's source at the pinned version, and any local patch;
   - the production value of every setting the tests leave at a default: cache store and what it may unserialize, session driver and cookie domain shared by subdomains, file owners and modes (CLI user against web server user), proxy / TLS (a proxy that ends TLS and talks plain http to the origin), host routing, the frontend build manifest, queue and scheduler drivers (memory note test-env-parity);
   - the same value read outside the backend language: JavaScript, templates, a JSON response, a DB column another app reads, a cron or queue job on the server, a script that parses the output;
   - code three calls downstream, and what runs on deploy (migrations, cache rebuilds, a worker on old code).
4. **Judge each risk honestly**: a real chance and a real cost. Keep the confirmed risks; list the checked-and-cleared ones apart. Cite a real `file:line`; a search that finds nothing is an answer, named with the search; never invent a caller or an API.
5. **Prove the one fact.** Write the script in the task folder, run it (tests by file or filter, the way the project's rules run them), and show the exact command and its raw output. If it cannot be proven cheaply, mark it unproven.

## Hand back

- **What it does**, including the part that is not obvious.
- **The one fact it is safe because of**, the ladder step it reached, and the proof (command + raw output), or "unproven".
- **Risks**, only real ones: how it breaks, `file:line`, how likely and how bad, how to check.
- **Cleared**: what was checked and why it is fine.
- **Before merge**: the cheapest test or repro that catches the real bug, with the path of the script written.
