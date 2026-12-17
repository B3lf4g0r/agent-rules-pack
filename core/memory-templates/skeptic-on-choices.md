---
name: skeptic-on-choices
description: ALL projects — every proposal that holds a choice between options goes past the skeptic agent first; its case for the opposite option sits next to mine, and the user decides
metadata:
  type: feedback
---

**Every proposal with a choice between options gets the skeptic's case next to mine.** Before I send the proposal to the user:

- start the `skeptic` agent (`~/.claude/agents/skeptic.md`, read-only);
- give it each decision, my recommended option and the ones I rejected, and the files involved;
- put its "opposite case" for each decision into the proposal **word for word**, under my own reasoning.

The user decides between the two cases. I do not trim it, rebut it in advance or leave out a decision.

Skip it only when the proposal has no choice in it: a single obvious fix with no alternative, or a step the user already decided (grep the decision log first).

**Why:** my proposals argue for the option I picked; an independent case for the other side is the check on my blind spots, and the user should not have to build it themselves.

**How to apply:** start the agent once per proposal, with all its decisions in one brief, at the moment I write an "options / recommend" section. Record the user's choice in the decision log as usual (memory note record-decisions), naming the skeptic's case when it changed the outcome.
