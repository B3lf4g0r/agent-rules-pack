// PostToolUse hook (Edit|Write), every project: runs `shellcheck -S error` on a *.sh file the moment it is written,
// not at CI. A finding comes back to the model next to the tool result (PostToolUse "decision":"block": the edit
// stays, the reason is shown); silent otherwise.
// shellcheck exit codes: 0 clean, 1 findings, 2+ could not check. Only 1 is reported: shellcheck missing from PATH,
// failing to start or timing out (status null) is not the file's fault and never blocks an edit.
'use strict';
const fs = require('fs');
const { spawnSync } = require('child_process');
const { readInput } = require('./lib-state');

const input = readInput();
const fp = String((input.tool_input || {}).file_path || '');
if (!/\.sh$/i.test(fp) || !fs.existsSync(fp)) process.exit(0);

// no shell: a path with spaces stays one argument
const r = spawnSync('shellcheck', ['-S', 'error', fp], { encoding: 'utf8', timeout: 60000, windowsHide: true });
const found = String(r.stdout || '').trim();
if (!r.error && r.status === 1 && found) {
    const reason = 'post-edit: shellcheck -S error found problems in ' + fp + '. Fix them now:\n'
        + found.split('\n').slice(0, 20).join('\n');
    process.stdout.write(JSON.stringify({ decision: 'block', reason }) + '\n');
}
process.exit(0);
