---
name: big-plans-run-with-brain
description: ALL projects — new work whose plan has more than 5 steps runs with /brain; /brain is typed by the user, so stop and hand over the command; work the user already approved runs here
metadata:
  type: feedback
---

**New work with more than 5 steps runs with `/brain`.** `/brain` is the skill in `~/.claude/skills/brain/SKILL.md`: a planning model plans and decides, opus-builder / sonnet-checker / haiku-worker subagents do the work, and it waits for the user's yes on its plan. It has `disable-model-invocation: true`, so the Skill tool cannot start it: when a new job needs more than 5 steps, stop before brainstorming or planning it and hand the user the exact line to type, `/brain <the job and what done means>`. Jobs of 5 steps or fewer keep the normal path.

**Not for approved work.** A fix, a variant the user chose, or a step they already said yes to runs in this session, whatever its step count. Handing it back as a `/brain` line costs the user a turn and repeats a decision they made.

**Why:** a big job planned inline mixes planning and doing in one long context; `/brain` keeps the plan with one model, hands the parts to cheaper subagents with clear briefs, and has the result checked before it is called done.

**How to apply:** at the moment a request for new work turns out to need more than 5 steps (count the steps you would put in the plan), do not start a brainstorming or plan-writing skill; say in one line that the job is over 5 steps and give the `/brain …` line in the final message (see [[deliverables-in-final-message]]). If unsure whether it crosses 5, ask. Related: [[working-rules]], [[think-before-acting]].
