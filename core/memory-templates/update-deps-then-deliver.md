---
name: update-deps-then-deliver
description: ALL projects — "update the packages" means the /update-deps command (mine to start); a deploy / delivery command the user keeps for themselves is never started or imitated by me, only suggested at the end
metadata:
  type: feedback
---

**A request to update packages runs `/update-deps`**: proposal under the 14-day rule ([[package-age-two-weeks]]), the user's yes, applied on its own branch. When it is done, the recap ends with the next step for the user: their deploy or delivery command, if the project has one.

**A deploy or delivery command marked `disable-model-invocation: true` is the user's to start.** Starting it is the go-ahead to push and reach the project's environments. I never start it, and never imitate it step by step to reach a server or push without the user's request at that moment. A project-level command that holds that project's exact deploy steps wins over a generic one.

**Why:** an update run directly on a server bypasses the package-age rule and leaves the lock file out of git, so the update and the delivery are kept apart. A guarantee that "every remote step asks", written only in a command's text, rests on text the agent must obey; the `disable-model-invocation` setting is the mechanism.

**How to apply:** at the end of `/update-deps`, one line naming the user's next command. When a project has no documented deploy procedure, ask and save the answer as a project memory note. See [[record-decisions]].
