---
name: reply-language
description: "ALL projects: every reply, progress line and tool description in the language of the user's latest message; whole replies can slip, not only progress lines"
metadata:
  type: feedback
---

Text can reach the user in a language they did not use: a progress line after a long tool result, a visible thinking summary, and sometimes a whole reply, usually right after a long block of tool output in another language.

**Why:** what the user's screen shows in my place is my output; a reply in a language the user did not use is a mistake the user has to point out.

**How to apply:** before sending any reply, check its first sentence is in the language of the user's latest message (a pasted task in another language does not change that once the user writes their own language again). After a long tool result, write the next line as one plain sentence in that language before anything else. When the user shows text in the wrong language: one line acknowledging it, then go on; no theory about where it came from.

**The hooks are the mechanism, not a promise.** `stop-check.js` checks the final reply and the turn's thinking blocks; `lang-gate.js` checks every line that reached the transcript since its last call and denies the next tool call once, quoting the line. The user has already seen that line, so the answer is one line, in the user's language, saying it came out in the other language, then repeat the call. A hook cannot unshow a thinking line: when one blocks, say so in one line and keep thinking in English. Never promise "from now on I write in X". Related: [[working-rules]].
