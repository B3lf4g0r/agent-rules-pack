#!/usr/bin/env node
'use strict';
// "raw output" cases for stop-check.js (memory note raw-test-output-first). A turn that ran a test / check command
// through Bash or PowerShell must show the output in a fenced code block in its reply; otherwise the hook blocks once
// with a reason starting `raw output:`. Each case writes a fake transcript of one turn (an English user message, so
// the language check stays out, one tool call with its result, then the final reply), runs the hook with stdin JSON
// as Claude Code sends it at Stop, and checks block / pass and, for a block, the start of the reason.
//
//   node stop-check-raw.js                 the pack's hook (../core/hooks)
//   node stop-check-raw.js --hook <file>   another copy (run next to the pack's lang-drift.js / lib-state.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hooks = path.join(__dirname, '..', 'core', 'hooks');
const argHook = process.argv.indexOf('--hook');
const src = argHook > 0 ? path.resolve(process.argv[argHook + 1]) : path.join(hooks, 'stop-check.js');
if (!fs.existsSync(src)) { console.error(`setup: hook ${src} not found`); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-check-raw-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
for (const f of ['lib-state.js', 'lang-drift.js']) fs.copyFileSync(path.join(hooks, f), path.join(work, f));
const hook = path.join(work, 'stop-check.js');
fs.copyFileSync(src, hook);

const EN_USER = 'yes, apply the change and run the tests for that area';
const PLAIN_REPLY = 'The change is in place and the login tests ran: 12 passed, 0 failed, exit code 0.';
const FENCED_REPLY = 'The change is in place and the login tests ran.\n\n```\nTests:    12 passed (31 assertions)\nDuration: 2.41s\nexit=0\n```\n';

let n = 0;
const asst = (content) => ({ type: 'assistant', message: { role: 'assistant', content } });
const result = (id, content) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
// one turn: user message, one tool call (`tool` = Bash | PowerShell, `command`) and its result, then `final`
function run(tool, command, final, extra = {}) {
    const file = path.join(work, `t${++n}.jsonl`);
    const id = 'toolu_raw_1';
    const lines = [
        { type: 'user', message: { role: 'user', content: EN_USER } },
        asst([{ type: 'tool_use', id, name: tool, input: { command, description: 'Run the tests' } }]),
        result(id, 'Tests:    12 passed (31 assertions)\nDuration: 2.41s'),
        asst([{ type: 'text', text: final }]),
    ];
    fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const input = { session_id: 's', transcript_path: file, cwd: work, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: final, ...extra };
    const p = spawnSync(process.execPath, [hook], { input: JSON.stringify(input), encoding: 'utf8' });
    if (p.status !== 0) return `exit ${p.status}: ${p.stderr}`;
    const out = p.stdout.trim();
    if (!out) return 'pass';
    try { const j = JSON.parse(out); return j.decision === 'block' ? 'block: ' + String(j.reason).replace(/^stop-check:\n- /, '').slice(0, 60) : out; } catch (e) { return `bad output: ${out}`; }
}

const TEST_CMD = 'vendor/bin/pest tests/Feature/Auth/LoginTest.php > /c/work/app/temp/out.txt 2>&1';
const cases = [
    ['test command, reply without a fenced block', () => run('Bash', TEST_CMD, PLAIN_REPLY), 'block: raw output:'],
    ['test command, reply with a fenced block', () => run('Bash', TEST_CMD, FENCED_REPLY), 'pass'],
    ['non-test command (git status), plain reply', () => run('Bash', 'git -C /c/work/app status --short', PLAIN_REPLY), 'pass'],
    ['test command, stop_hook_active true', () => run('Bash', TEST_CMD, PLAIN_REPLY, { stop_hook_active: true }), 'pass'],
    ['PowerShell php artisan test --filter=X, plain reply', () => run('PowerShell', 'php artisan test --filter=X', PLAIN_REPLY), 'block: raw output:'],
    ['node tests/run.js, plain reply', () => run('Bash', 'node tests/run.js > out.txt 2>&1', PLAIN_REPLY), 'block: raw output:'],
];

let fail = 0;
console.log(`hook: ${src}`);
for (const [name, fn, want] of cases) {
    const got = fn();
    const ok = got.startsWith(want);
    if (!ok) fail++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(52)} want ${want.slice(0, 24).padEnd(24)} got ${got}`);
}
console.log(`Result: ${cases.length - fail} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
