---
name: no-recheck-known-facts
description: ALL projects — a fact already settled in this session (a command result, what the user did or did not run) is used as it is; no search, read or test to "confirm" it
metadata:
  type: feedback
---

**What this session already settled is used as it is, not checked again.** A tool result from earlier in the session, a file I just wrote, and what the user ran or did not run (a `!` command shows in the conversation, or it did not happen) are facts. No Glob, Grep, Read or test run to confirm them. A new check is only for something that can have changed since: the user says they ran a command, time passed with a process running, or another session touches the same files.

**Why:** a search for something the conversation already answered costs time and turns a one-line change into a detour; and describing what I did from memory instead of from the tool calls produces claims the user's screen disproves.

**How to apply:** before any search or read, name what it can tell that the conversation does not already show. If nothing, skip it and act on what is known. When asked what I did, answer from the tool calls of this session, never from memory of my intent. Related: [[working-rules]] (no claim without evidence), [[think-before-acting]].
