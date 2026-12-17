---
name: write-down-what-the-user-did
description: ALL projects — what the user says they did outside the repo (SQL run on live, a merge, a button in admin, a mail sent) is written to a file in the same turn, with the time and their words; "noted" only with the file path next to it
metadata:
  type: feedback
---

**What the user tells me they did outside the repo goes into a file in the same turn.** A SQL script run on live, a pull request merged, a button pressed in an admin page, a mail sent, a command run in their own terminal: the conversation is the only place that fact exists, and it is gone when the session ends. Write it down before anything else in that reply: the date and time (from `date`), what they did, their words quoted. The place is `docs/STATUS.md` when a branch is open for it; otherwise `temp/<the work's folder>/state.md`, which needs no branch. "Noted" is written only with the path of the file next to it. When a branch for the docs opens later, the lines in `state.md` move into `STATUS.md`.

**Why:** a fact acknowledged in chat and written nowhere is lost with the session: the status file keeps saying the step is still to do, and the next session asks the user again. A guard that refuses a docs branch is no excuse: a line in `temp/` needs no branch.

**How to apply:** the moment a message reports something the user did, the first tool call of the reply is the Write/Edit that records it. A new session that starts from an old note (`/resume-handoff`) searches the earlier sessions' transcripts before it asks anything; a question goes to the user only for what neither the files nor the transcripts hold. Related: [[project-status-file]], [[think-before-acting]], [[no-recheck-known-facts]].
