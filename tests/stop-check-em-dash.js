#!/usr/bin/env node
'use strict';
// "em dash" cases for stop-check.js. A final reply to a Romanian user that uses "—" outside code, quotes and "> "
// lines blocks once with a reason starting `em dash:`. English users and stop_hook_active turns pass.
//
//   node stop-check-em-dash.js                 the pack's hook (../core/hooks)
//   node stop-check-em-dash.js --hook <file>   another copy (run next to the pack's lang-drift.js / lib-state.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hooks = path.join(__dirname, '..', 'core', 'hooks');
const argHook = process.argv.indexOf('--hook');
const src = argHook > 0 ? path.resolve(process.argv[argHook + 1]) : path.join(hooks, 'stop-check.js');
if (!fs.existsSync(src)) { console.error(`setup: hook ${src} not found`); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-check-em-dash-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
for (const f of ['lib-state.js', 'lang-drift.js']) fs.copyFileSync(path.join(hooks, f), path.join(work, f));
const hook = path.join(work, 'stop-check.js');
fs.copyFileSync(src, hook);

const RO_USER = 'hai să vedem ce e în fișier';
const EN_USER = 'show me what is in the file';

let n = 0;
// one turn: user message, then the final reply as one text block
function run(user, final, extra = {}) {
    const file = path.join(work, `t${++n}.jsonl`);
    const lines = [
        { type: 'user', message: { role: 'user', content: user } },
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: final }] } },
    ];
    fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const input = { session_id: 's', transcript_path: file, cwd: work, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: final, ...extra };
    const p = spawnSync(process.execPath, [hook], { input: JSON.stringify(input), encoding: 'utf8' });
    if (p.status !== 0) return `exit ${p.status}: ${p.stderr}`;
    const out = p.stdout.trim();
    if (!out) return 'pass';
    try { const j = JSON.parse(out); return j.decision === 'block' ? 'block: ' + String(j.reason).replace(/^stop-check:\n- /, '').slice(0, 60) : out; } catch (e) { return `bad output: ${out}`; }
}

const cases = [
    ['Romanian reply with an em dash', () => run(RO_USER, 'Fișierul are două secțiuni — una pentru reguli și una pentru dicționar.'), 'block: em dash:'],
    ['Romanian reply without an em dash', () => run(RO_USER, 'Fișierul are două secțiuni: una pentru reguli și una pentru dicționar.'), 'pass'],
    ['Romanian reply, en dash in a range', () => run(RO_USER, 'Punctele 1–8 sunt noi în regulile tale.'), 'pass'],
    ['Romanian reply, em dash in a code block', () => run(RO_USER, 'Rândul din fișier este acesta:\n\n```\n- [Titlu](x.md) — descriere\n```\n'), 'pass'],
    ['Romanian reply, em dash in inline code', () => run(RO_USER, 'Separatorul din index este `—` pe fiecare rând.'), 'pass'],
    ['Romanian reply, em dash in a „…” quote', () => run(RO_USER, 'Nota spune „X — Y” pe primul rând.'), 'pass'],
    ['Romanian reply, em dash in a "> " quote line', () => run(RO_USER, 'Nota spune:\n\n> X — Y\n\nși atât.'), 'pass'],
    ['English user, reply with an em dash', () => run(EN_USER, 'The file has two sections — rules and a glossary.'), 'pass'],
    ['Romanian reply with an em dash, stop_hook_active', () => run(RO_USER, 'Fișierul are două secțiuni — una pentru reguli.', { stop_hook_active: true }), 'pass'],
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
