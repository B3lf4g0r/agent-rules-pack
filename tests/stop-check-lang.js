#!/usr/bin/env node
'use strict';
// Language cases for stop-check.js. Over a whole turn, a long Romanian reply can hide short English progress lines,
// and progress lines stored as thinking blocks shown as "updates" lines (thinkingDisplay) are lines the user reads.
// Each case writes a fake transcript of one turn (a Romanian user message, then assistant entries), runs the hook with
// stdin JSON as Claude Code sends it at Stop, and checks block / pass and, for a block, the start of the reason.
//
//   node stop-check-lang.js                 the pack's hook (../core/hooks)
//   node stop-check-lang.js --hook <file>   another copy (run next to the pack's lang-drift.js / lib-state.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hooks = path.join(__dirname, '..', 'core', 'hooks');
const argHook = process.argv.indexOf('--hook');
const src = argHook > 0 ? path.resolve(process.argv[argHook + 1]) : path.join(hooks, 'stop-check.js');
if (!fs.existsSync(src)) { console.error(`setup: hook ${src} not found`); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-check-lang-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
for (const f of ['lib-state.js', 'lang-drift.js']) fs.copyFileSync(path.join(hooks, f), path.join(work, f));
const hook = path.join(work, 'stop-check.js');
fs.copyFileSync(src, hook);

const RO_USER = 'da, aplică modificarea și rulează testele';
const RO_LINE = 'Aplic modificarea în fișierul de configurare.';
// long Romanian final reply: enough Romanian words to outweigh a short English line over the whole turn
const RO_REPLY = 'Am aplicat modificarea în fișierul de configurare și am rulat testul pentru partea atinsă. ' +
    'Rezultatul este în fișierul de ieșire din folderul sesiunii, cu codul de ieșire la final. ' +
    'Nu am schimbat nimic altceva, iar copia de siguranță este în folderul de backup, lângă raport. ' +
    'Dacă vrei, pot să pregătesc și pasul următor, dar aștept mai întâi răspunsul tău pe diff.';
const EN_LINE = 'Now I\'ll read the config file and check which of the rules match the template.';
const ES_LINE = 'Ahora reviso los archivos y después corro las pruebas del proyecto.';

// a "!" command: two entries, neither typed as a message by the user
const BANG = ['<bash-input>node build.js</bash-input>', '<bash-stdout>Done. Restart the app.</bash-stdout><bash-stderr></bash-stderr>'];
const NOTICE = '<task-notification>\n<status>completed</status>\n</task-notification>';
const INTERRUPT = '[Request interrupted by user]';

let n = 0;
const tool = (id) => ({ type: 'tool_use', id, name: 'Read', input: { file_path: 'C:/x.md' } });
const result = (id) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const asst = (content, extra = {}) => ({ type: 'assistant', ...extra, message: { role: 'assistant', content } });
// steps: [{ text } | { updates } | { thinking }] → one entry each, every one followed by a tool call and its result;
// `final` is the last reply (text), also sent as last_assistant_message
// `before`: contents stored as user messages after the Romanian one, before the turn's first reply
function run(steps, final, extra = {}, before = []) {
    const file = path.join(work, `t${++n}.jsonl`);
    const lines = [RO_USER, ...before].map((content) => ({ type: 'user', message: { role: 'user', content } }));
    steps.forEach((s, i) => {
        const id = `toolu_${i}`;
        if (s.text) lines.push(asst([{ type: 'text', text: s.text }]));
        if (s.updates) lines.push(asst([{ type: 'thinking', thinking: s.updates }], { thinkingDisplay: 'updates' }));
        if (s.thinking) lines.push(asst([{ type: 'thinking', thinking: s.thinking }]));
        lines.push(asst([tool(id)]), result(id));
    });
    lines.push(asst([{ type: 'text', text: final }]));
    fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const input = { session_id: 's', transcript_path: file, cwd: work, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: final, ...extra };
    const p = spawnSync(process.execPath, [hook], { input: JSON.stringify(input), encoding: 'utf8' });
    if (p.status !== 0) return `exit ${p.status}: ${p.stderr}`;
    const out = p.stdout.trim();
    if (!out) return 'pass';
    try { const j = JSON.parse(out); return j.decision === 'block' ? 'block: ' + j.reason.replace(/^stop-check:\n- /, '').slice(0, 60) : out; } catch (e) { return `bad output: ${out}`; }
}

const cases = [
    ['Romanian lines and reply', () => run([{ text: RO_LINE }], RO_REPLY), 'pass'],
    ['English final reply', () => run([{ text: RO_LINE }], EN_LINE + ' ' + EN_LINE), 'block: language: the user writes Romanian, but this reply'],
    ['short English text line, long Romanian reply', () => run([{ text: EN_LINE }], RO_REPLY), 'block: language: a line the user saw'],
    ['English "updates" line, Romanian reply', () => run([{ updates: EN_LINE }], RO_REPLY), 'block: language: a line the user saw'],
    ['Romanian "updates" line, Romanian reply', () => run([{ updates: RO_LINE }], RO_REPLY), 'pass'],
    ['English thinking (normal), Romanian reply', () => run([{ thinking: EN_LINE }], RO_REPLY), 'pass'],
    ['Spanish thinking, Romanian reply', () => run([{ thinking: ES_LINE }], RO_REPLY), 'block: thinking: a visible thinking block'],
    ['Spanish "updates" line, Romanian reply', () => run([{ updates: ES_LINE }], RO_REPLY), 'block: language: a line the user saw'],
    ['English in code only, Romanian reply', () => run([{ text: RO_LINE + ' `' + EN_LINE + '`' }], RO_REPLY), 'pass'],
    // after a block the model writes one Romanian line; stop_hook_active checks only that reply, so nothing loops
    ['rewrite after a block (stop_hook_active)', () => run([{ updates: EN_LINE }], 'Rândul de progres de mai sus a ieșit în engleză.', { stop_hook_active: true }), 'pass'],
    // entries the user did not type must not push the Romanian message out of the five that are looked at
    ['English reply after three "!" commands', () => run([], EN_LINE, {}, [...BANG, ...BANG, ...BANG]), 'block: language:'],
    ['Romanian reply after three "!" commands', () => run([], RO_REPLY, {}, [...BANG, ...BANG, ...BANG]), 'pass'],
    ['English reply after five notifications', () => run([], EN_LINE, {}, Array(5).fill(NOTICE)), 'block: language:'],
    ['English reply after five interrupts', () => run([], EN_LINE, {}, Array(5).fill(INTERRUPT)), 'block: language:'],
    ['English reply, user now writes English', () => run([], EN_LINE, {}, Array(5).fill('please run the build')), 'pass'],
    // words both languages have do not make an English user Romanian
    ['English user who says ok and merge', () => run([], EN_LINE, {}, Array(5).fill('ok, please merge it')), 'pass'],
    ['English user who says care and cat', () => run([], EN_LINE, {}, Array(5).fill('take care of the null case, then cat the file')), 'pass'],
    ['Romanian without diacritics: "am facut merge"', () => run([], EN_LINE, {}, [...Array(4).fill('please run the build'), 'am facut merge']), 'block: language:'],
];

let fail = 0;
console.log(`hook: ${src}`);
for (const [name, fn, want] of cases) {
    const got = fn();
    const ok = got.startsWith(want);
    if (!ok) fail++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(44)} want ${want.slice(0, 40).padEnd(40)} got ${got}`);
}
console.log(`Result: ${cases.length - fail} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
