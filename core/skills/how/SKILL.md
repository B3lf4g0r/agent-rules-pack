---
name: how
description: Explains how a part of the codebase works (subsystem, feature flow, runtime trace, "where does this live", "is X still used") from code read now. Use only when the user types /how.
argument-hint: "[the question]"
disable-model-invocation: true
---

# How

Answer a "how does X work" question at the level of a senior engineer starting work in that area: enough for a
working mental model, not annotated source. Read-only: no edit, no command that changes state, no next step.

## 1. Read the question

Name what is asked: a subsystem, a feature flow, a structure overview, a runtime trace, or a reach question ("is X
still used", "who calls Y"). If it is ambiguous, write your best reading in one line and go on; the user will redirect.

Before exploring, grep the project's own record (status file, plan, decision log, memory) for the topic: a decision or
a gotcha written there goes into the answer with its `path:line`.

## 2. Pick the approach

- **Inline (default).** Glob, Grep and Read yourself. This covers one module, one flow through a few files, and every
  reach question. Start from the entry point (route, command, job, event), follow the call chain, read the real code,
  stop when every step from trigger to effect is traced.
- **Explore agents (only for a cross-cutting subsystem).** Use them when the answer spans several layers or services
  that inline reading would not cover in about a dozen reads (e.g. tenancy across middleware, models, jobs and
  broadcasting). Say in one line before launching what each will trace and that parallel agents can bring permission
  prompts. Launch 2-3 `Explore` agents in one message, each on a distinct slice, with this brief:

  > Read-only. No `cd`; Read, Grep and Glob with absolute paths; at most single `git -C <dir>` read commands, no
  > `&&`, `;` or pipes. Question: <question>. Your slice: <slice>. Find the entry point, trace the flow, read the key
  > types, find where the slice meets the rest, note anything surprising. Return: components (name, path, one line),
  > flow (step, function, `path:line`), boundaries, non-obvious things, and what you could not trace. Never guess
  > from a file name.

  Then reconcile their findings yourself: merge overlaps, settle contradictions by reading the code, and write the
  answer. No separate synthesizer agent.

## 3. Answer

Use the sections that fit; skip the rest.

- **Overview.** 1-2 paragraphs: what it is, what it does, why it exists.
- **Key concepts.** The types, services or tables needed to follow the rest, one line each.
- **How it works.** The flow in prose: trigger, steps, where data goes, decision points, with `path:line` for each
  step. A diagram (mermaid or ASCII) only when components talk to each other in a way prose hides.
- **Where things live.** The few files someone needs to start working there.
- **Gotchas.** Non-obvious behaviour, historical reasons, sharp edges, and what the record (memory, decision log)
  says about this area.

Every fact cites the file read in this session. What you could not trace is said plainly, never filled in. Concrete
language: "`OrderController::store()` calls `TenantRule`", not "the controller delegates validation".
