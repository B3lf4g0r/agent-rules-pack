---
name: deliverables-in-final-message
description: ALL projects — code, commands or anything the user must copy goes in the final message of a turn, never in text between tool calls (the UI collapses it to a one-line summary)
metadata:
  type: feedback
---

Anything the user must copy (code, a command, a file's content) goes into the final message of the turn, in full.

**Why:** text written between tool calls is collapsed into a one-line summary on the user's screen; only the final message of a turn is shown whole. Code written mid-turn and then called "the script above" sends the user to something they cannot see.

**How to apply:** a mid-turn request for something to copy is answered in the final message of that turn, in full; or I stop the tool calls and end the turn with it. Never refer to "above" for content given mid-turn; repeat it. Related: [[working-rules]].
