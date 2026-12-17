---
name: create-verification-skill
description: Generates a project-local verify-<app> skill that drives the real app the way a user does (hosts, launch, doctor, drive, evidence, cleanup, feature map). Use only when the user types /create-verification-skill.
argument-hint: "[project folder, if not the current one]"
disable-model-invocation: true
---

# Create a verification skill

Write, for one project, a skill that the next agent reads cold in the middle of a task and follows to launch the app,
check it is worth driving, drive one feature like a user, keep the evidence and clean up. The output lives in the
project: `.claude/skills/verify-<app>/` (`SKILL.md`, `features/`, `scripts/` when a helper is needed).

The global rules win over anything below: propose before writing, ask where a fact or a decision is missing, no claim
without evidence from this session, never restart or reconfigure a shared service, never connect to production unless
the user asks for that connection at that moment.

## 1. Interview the repo, not the user (read-only)

Answer these from files read now, each fact with `path:line`. Ask the user only what the files cannot show.

- **Read first:** the project's `CLAUDE.md`, `docs/STATUS.md` (or the status file the project memory names), the
  project memory under `~/.claude/projects/<project>/memory/` (hosting, test environment, how commands run),
  `.env.example` (never `.env`), the route files, existing harnesses (browser tests, Playwright specs, helper
  scripts under `scripts/` or `temp/`).
- **Surface:** what does a user touch? Web UI, CLI, API? Pick the primary one; list the others.
- **Hosts:** every place the app runs: local (the dev server, a local reference instance), staging / test deploys,
  production. Classify each one with the rule in section 3 and cite where the project says what it is.
- **Run:** the project's own dev command, port, env, seed data, the local accounts (user names and roles only), and
  the environment the project runs commands in (directly, a VM, a container or a wrapper script its rules name).
- **Drive:** the browser automation tool available in this setup (for example the Claude in Chrome extension tools, or
  an existing Playwright setup). Note what the browser needs to reach the host (hosts-file entries, Basic Auth, a
  second factor) and the fallback when the first tool is missing.
- **Observe:** what proves a result: screenshot / GIF, page text, network and console logs, the app's log files, a
  read-only DB query, the mail sink.
- **Isolate:** can two instances run side by side (ports, data)? Several projects on one machine share one
  `localhost`, so a port may already belong to another project's server. If two cannot run at once, the generated
  skill says so and refuses to drive an instance it did not start.

**A broken checkout is reported, not fixed.** If the app does not build or start as it is (missing dependency,
failing migration, stale build, missing hosts entry), stop that part, report the exact failure (command, raw output,
`exit=`), and propose the fix as its own item. A skill written against a broken base teaches wrong steps; a fix the
user did not approve is a change nobody asked for.

## 2. Propose, then wait

Present in one message, before writing any file:
- the interview facts with `path:line`, and every fact you could not find, marked as a question;
- the host table (section 3 "Hosts" below) and which hosts the proving run in step 5 will touch;
- the full text of every file you will create, and the branch it goes on (the project's branch rules apply; committing
  is a separate step the user approves, and git commands never contain the word "claude", so a `.claude/` path is
  staged by a pathspec without it or committed by hash; see memory note no-claude-in-git-commands).

When the proposal holds a choice between options, run it past the `skeptic` agent first and put its case next to
yours word for word (memory note skeptic-on-choices). Write nothing until the user says go.

## 3. Generate the skill

`.claude/skills/verify-<app>/SKILL.md` with frontmatter `name: verify-<app>`, a `description` naming the app, the
surface and when to use it, and `disable-model-invocation: true` unless the user asks for it to load on its own.
Sections, each grounded in the interview (a fact not found stays a marked question, never a guess):

- **Hosts.** A table: host, what it is, source (`path:line`), class. Classes:
  - *local*: the dev server and any local reference instance: drive without asking.
  - *staging*: a test deploy the project names as one: drive without asking, read-mostly; a write (a saved form, a
    sent mail) only when the task needs it and the host's outside effects are off (cite where that is recorded).
  - *production*: only when the user asks for that host at that moment; one earlier request is not standing
    permission. A standing exception counts only if the project memory records it for HTTP; an SSH read-only
    exception does not cover browsing.
  - *ask*: anything the files do not settle. Treat as production until the user answers.
- **Credentials.** Where each account's secret lives (a file name and a section, e.g. "CLAUDE.md § Environment",
  "`.env` key `X`"), never the secret itself. Rules: type it with the browser tool's form input; never print it in a
  reply, a command, a log, an evidence file or memory; never `cat` / `grep` / `cut` a credentials file (memory-guard
  asks on them).
- **Launch.** The exact commands, in the environment the project's rules name for running commands (directly, a VM,
  a container or a wrapper script). A long-lived server is started by a helper script run in the background and is
  ready when a named URL answers. A service the app needs (database, cache, mail sink) is used as it is: if it is
  down, report it and ask; never start, stop, restart or reconfigure a shared service. A run that needs its own
  services goes in an isolated container with its own network, if the project has one.
- **Doctor.** One read-only check that answers "is this instance worth driving": our process is up (pid from our pid
  file), the port is ours, the health URL answers, the build matches the checkout (commit / version), the account can
  sign in. Run it first, and again whenever anything looks off.
- **Drive.** Load the browser automation tools first (with the Claude in Chrome tools: in one ToolSearch call, and
  read its browser skill when one is installed). Work in a new tab, never in one of the user's tabs. Prefer stable
  handles: route paths and names, ARIA roles and accessible names, visible labels; never coordinates or tab order.
  Name the page component or view each route renders so a reader can find the code.
- **Evidence.** Everything goes into the project's `temp/YYYY-MM-DD-verify-<topic>/` (date from `date`): screenshots /
  GIF, page text, console and network excerpts, the log lines, the read-only DB query and its output. Proof standards:
  exercise the real user path, not internal setters or test-only routes; capture the action and the resulting state;
  check side effects (row written, mail in the sink, file stored) with a second, read-only view; a dry-run or a "test
  mode" is checked by observing what it really skips. The report separates "checked locally" from "checked on
  staging", and says what was not checked (memory note test-env-parity).
- **Cleanup.** Stop only what this run started, by the pid it recorded; never kill by process name, never a shared
  service. Data the run created is removed or restored, as the project's test-data convention says. Cleanup never
  removes the evidence folder. A run is finished when its processes are gone, not when its result file exists: check,
  and name anything that was left.
- **Helpers.** Any script the skill ships sits in `scripts/`, runs the way the Launch section says, is shown with its
  full invocation in the skill body, and contains no secret.

## 4. Seed the feature map

`.claude/skills/verify-<app>/features/README.md` plus one file per user-facing feature, top 3-5 to start (from routes,
menus and the status file). Follow `references/feature-map-example/`: the README holds the baseline preconditions,
driving conventions, proof rules and an index; each feature file has an H1, one paragraph, and exactly four H2s:
`Sub-features`, `How to get to it (user POV)`, `Driving it with <browser tool>`, `Gotchas`. A proof that drives one
entry point is incomplete when the map lists others.

## 5. Prove the generated skill once, on a local host

After the user approves the files and they are written: launch, doctor, drive ONE mapped feature, capture evidence,
clean up, then confirm the evidence folder still holds every file. Local hosts only, unless the user names a staging
host for this run. Show each command and its raw output (`exit=` line included) before your reading of it (memory note
raw-test-output-first). When a step fails: run the generated cleanup, then report the failure and propose the change
to the skill; a change to the approved files is proposed, not slipped in. A skill that was never run is a draft.

## 6. Hand back

Report: the files written, the host table, the one feature proved with its evidence path, what stays unverified
(each item with the check that would settle it), and the open questions. Suggest the status-file line; do not write
it unless that was in the approved proposal.
