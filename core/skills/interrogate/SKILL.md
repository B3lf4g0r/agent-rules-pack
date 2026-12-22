---
name: interrogate
description: Adversarial review of a large or risky diff by three read-only reviewers on different Claude models (fable, opus, sonnet), sorted into Act on / Consider / Noted / Dismissed with an agreement map. Changes nothing. Use only when the user types /interrogate.
argument-hint: "[files, branch or commit range; default: this branch against the repo's base]"
disable-model-invocation: true
---

# Interrogate

Three reviewers on three Claude models get the same diff, intent and rubric. A finding two or three of them raise on
their own is a strong signal; a lone finding is worth reading and weighed lower. All three are Claude models, so
their blind spots overlap more than across vendors: agreement is weaker evidence than the name suggests.

The deliverable is a verdict. Change nothing: no edit, no commit, no push, no PR.

**When to use it.** Large diffs (many files, or a change to shared code: middleware, auth / session, tenancy, base
models, config, migrations on busy tables) or risky ones (security, money, data deletion, a deploy path). For a
routine diff, say so in one line and suggest the built-in `/code-review` instead; run this only if the user confirms.

## 1. Scope

- Files or a range the user named: use those.
- Otherwise this branch against the repo's real base. Find it with
  `git -C <repo> symbolic-ref refs/remotes/origin/HEAD`; if that fails, read the project's CLAUDE.md / memory for the
  main branch; if still unknown, ask. Never assume `main`: some repos use another base branch. Then
  `git -C <repo> diff <base>...HEAD` and `git -C <repo> log --format=%s <base>..HEAD`.
- Add the context files a reviewer needs (callers, types, the touched config).

## 2. Intent

Write one paragraph: what the change is meant to do, from the user's request, the commit messages, the plan or status
file, and the code. Reviewers challenge whether the change achieves it, not the intent itself. If the intent is
unclear, ask before launching.

## 3. Launch the reviewers

Say in one line that three agents start and may bring permission prompts. Then launch `interrogate-reviewer-fable`,
`interrogate-reviewer-opus` and `interrogate-reviewer-sonnet` in one message, each with the same prompt built from
`references/reviewer-prompt.md`: intent, the diff (or file list with paths), and `references/rubric.md`, followed by
the sections of the `review-lenses` skill that match the diff ("Any diff" always; the PHP, WordPress and Vue lenses
when their files are touched). If an agent fails to start, report which one and continue with the others; do not substitute a
model on your own.

## 4. Synthesize

1. Parse every finding.
2. Merge duplicates described differently; record which reviewers raised each.
3. Mark consensus (2+ reviewers) and lone findings.
4. Note disagreements: one reviewer flags what another says is fine.

## 5. Lead judgment

You hold the context the reviewers lack: the goal, the constraints, what was tried, the project's recorded decisions
(grep the decision log before dismissing a finding as "decided"). Filter, do not aggregate:
- A hypothetical ("what if this is null") is a finding only if you trace a caller that makes it so.
- "I would have done it differently" without a concrete failure is dismissed, with the reason.
- A suggested abstraction for one call site is premature.
- A finding that flags a pattern consistent with the rest of the codebase, or code the change did not touch, is
  missing context.
- Security and correctness findings get extra scrutiny even from one reviewer.
- More than five items in Act on usually means the filtering was too soft.

Buckets:
- **Act on.** Real problems in correctness, security or maintainability given the goal; would block a merge.
- **Consider.** Legitimate, but the cost / benefit is unclear now.
- **Noted.** Valid, low impact at this stage.
- **Dismissed.** Wrong, nitpicky or missing context, each with a one-line reason so the user can override it.

**When the user says "minor ones too" (or "inclusiv minorele"), Consider and Noted items are fixed as well**, in the
same pass, before merge or push (global rules file, "Review findings"). The buckets still show what each item is; they
are not a reason to leave it. Fixing anything starts only after the user's go on the list.

## Output

### Intent
> the paragraph from step 2

### Reviewers
- fable: N findings · opus: N findings · sonnet: N findings (or "did not start: <reason>")

### Act on
Each: what is wrong, `path:line`, who raised it, why it matters.

### Consider
Each: the point, who raised it, the trade-off.

### Noted
Short list, who raised each.

### Dismissed
Each: the finding, who raised it, why it was dismissed.

### Agreement map
Where the reviewers agreed, where they split, and what that pattern says.
