---
name: recall
description: Searches old Claude Code sessions on this machine (the user's prompts and the agent's text replies) for words, and answers from the hits. Use when the user asks what was said or decided in an earlier session, or before calling something open or not decided.
argument-hint: "<words> [--project X] [--since YYYY-MM-DD] [--who user|agent|all]"
---

# Recall

Find what was said or decided in an earlier session. Read-only: no edit, no state change, no next step.

## 1. Search

Turn the request into 1-3 distinctive words (a term, a file name, a version, a ticket id; in the language the
sessions used them). Run one command:

```
node ~/.claude/ops/recall.js <words> [--project <part of folder name>] [--since YYYY-MM-DD] [--who user|agent|all] [--max 20]
```

A run reads the session transcripts in `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects` when that variable is
set) and prints only redacted snippets. With many sessions a run takes several seconds. Never open a `.jsonl` file
yourself, and never re-run the search without `recall.js`.

If there are no hits, try one other wording (a synonym, the other language, fewer words). After two empty searches,
say what you searched for and stop.

## 2. Answer

- Lead with the answer, then the hits it rests on: date, project, who said it (user or agent), the snippet.
- A decision counts as made only where the user's own words say so ("yes", "option 2", "approved", or the same in
  their language, such as "da", "varianta 2", "aprob"). An agent reply alone is a proposal, not a decision; say so.
- When later hits contradict earlier ones, the newest wins; show both.
- Give the full session id when the user may want to reopen it: `claude --resume <id>`.
- Check the project's own record too (decision log, `docs/STATUS.md`, memory) with Grep; a fact written there beats a
  transcript snippet. Cite it as `path:line`.
- A snippet may still hold a secret the redaction missed: never repeat a password, key, token, e-mail or IP from it;
  write [hidden].
