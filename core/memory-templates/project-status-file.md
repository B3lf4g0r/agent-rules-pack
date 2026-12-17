---
name: project-status-file
description: ALL projects — read docs/STATUS.md at session start; update it at the end of each finished task (where we are, next steps, open questions), so a new session starts from it instead of a long one continuing; checkboxes only where finished steps stay in the list
metadata:
  type: feedback
---

**Each project keeps `docs/STATUS.md`**: where the work stands, the next steps, and the open questions. If the project already has a status or plan file that does this job, use that one instead and do not create a second.

**At session start**, read it before anything else in the project. **At the end of each finished task**, update it in the same branch and commit as the work: mark or remove what was done, add what comes next, remove questions that were answered (an answered choice also goes into the decision log, see [[record-decisions]]). A project without the file gets one the first time a task finishes.

**What happens after the merge** (a deploy, a run on a server, the user's own steps) goes into the work's `temp/<date-topic>/state.md` at once and reaches STATUS.md with the next work branch. Never a PR that holds only STATUS.md: each one costs the user one more review and merge.

The file holds state, not history: keep it short (one screen). Finished items older than the current stage go out; git keeps them.

**Checkboxes only where they show something.** A project whose finished steps stay in the list for a while (a staged plan, a release checklist, where the done items show progress) writes them as `- [ ]` and ticks them `- [x]`. A project whose finished steps are removed at the next update, or whose work is tracked in an issue tracker, writes plain `- ` bullets: there a box is never seen ticked, so it only repeats what the issue says.

**Why:** long sessions get expensive, because every call re-sends the whole context. A status file kept up to date makes a new session cheap to start, so a finished stage can end the session instead of growing it.

**How to apply:** when the recap suggests a new session, the handoff is the updated STATUS.md (`/handoff` writes it, `/resume-handoff` starts from it), plus a `temp/` note only for detail that does not belong there, such as a deploy done after the last merge. Before calling anything open, grep it together with the plan and the decision log (see [[think-before-acting]]).
