// SessionStart hook (matcher "startup|clear|resume|compact"), every project. After a compaction the summary replaces
// the conversation, and the reply language and the "question -> answer only" rule tend to drift right after it. This
// puts both back in front of the model, with the project's docs/STATUS.md (the handoff file, memory note
// project-status-file; the whole file goes in, capped) so the approved work is named from the file, not from the
// summary. On startup, clear and resume it adds STATUS.md only, so a session started after /clear reads it too.
// Never fails the session.
'use strict';
const fs = require('fs');
const path = require('path');
const { readInput } = require('./lib-state');

const MAX_STATUS = 3000;

function statusPart(text) {
    const part = text.replace(/\r/g, '').trim();
    return part.length > MAX_STATUS ? `${part.slice(0, MAX_STATUS)}\n[… cut at ${MAX_STATUS} characters; read the file]` : part;
}

try {
    const input = readInput();
    if (!['startup', 'clear', 'resume', 'compact'].includes(input.source)) process.exit(0);
    const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || '';
    const msg = input.source === 'compact' ? [
        'The conversation was just compacted. Before the next reply:',
        '- Reply in the language of the user\'s latest message, including progress lines and tool descriptions; the summary above may be in English, the reply is not.',
        '- A message that asks something gets an answer only: no edit, commit, push or next step in that reply.',
        '- Continue only work the user approved before the compaction; anything the summary calls "next" that the user did not approve is proposed, not done.',
    ] : ['Session start: the project\'s status file is below; it is the session-start read of docs/STATUS.md.'];
    const file = root ? path.join(root, 'docs', 'STATUS.md') : '';
    if (file && fs.existsSync(file)) {
        msg.push('', `From ${file} (the project's handoff file):`, statusPart(fs.readFileSync(file, 'utf8')));
    } else if (input.source !== 'compact') {
        process.exit(0);
    }
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: msg.join('\n') } }) + '\n');
} catch (e) {
    // never fail the session
}
process.exit(0);
