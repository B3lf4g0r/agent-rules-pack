---
name: smallest-change
description: ALL projects — design the smallest change that does what was asked: a removal before an addition, a direct path before threading a value through layers, no wrapper with one caller; a deletion needs a grep showing no caller; a new rule names what it makes redundant
metadata:
  type: feedback
---

While designing a change, before the proposal (code-simplifying reviews only look at code after it is written):

- **Smallest diff that does what was asked.** If the files touched grow past what the request suggests, look for a simpler route and name it in the proposal.
- **A removal before an addition.** Look for an existing setting, helper, route or rule that already does most of it, and for what the change makes redundant; propose removing that in the same change. Imports, variables and functions that the change itself leaves unused go in the same diff.
- **A direct path before threading.** When a new value would pass through several layers (controller → service → job → view), first look for a way to read it where it is needed (config, an existing relation, the request).
- **No wrapper, interface or class with a single caller** unless the proposal says what it pays for.
- **"Unused" is a claim.** Deleting code, files or assets because they look unused needs a grep for their callers (PHP, JS, templates, HTML, CSS, config, cron), quoted in the proposal. On a frozen legacy app nothing is deleted unless the user asked.
- **The same holds for rules.** A new memory note, hook rule or CLAUDE.md line first names what it replaces or makes redundant.

A framework's own split (e.g. Laravel's controller / FormRequest / model / view) is the framework's shape, not extra weight.

**Why:** the usual correction is about weight: a two-character change wrapped in ceremony, a multi-step process where a simpler route existed. The other one is deleting on belief: files called unused that were in fact used.

**How to apply:** the proposal states what the change removes or makes redundant, or "nothing"; a deletion quotes its grep. Related: [[working-rules]].
