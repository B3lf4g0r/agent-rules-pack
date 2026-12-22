#!/usr/bin/env node
'use strict';
// "command pointer" cases for stop-check.js. A final reply that asks the user to run "the command above" / "comenzile
// date mai devreme" instead of writing the command there blocks once with a reason starting `command pointer:`.
//
//   node stop-check-command-pointer.js                 the pack's hook (../core/hooks)
//   node stop-check-command-pointer.js --hook <file>   another copy (run next to the pack's lang-drift.js / lib-state.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hooks = path.join(__dirname, '..', 'core', 'hooks');
const argHook = process.argv.indexOf('--hook');
const src = argHook > 0 ? path.resolve(process.argv[argHook + 1]) : path.join(hooks, 'stop-check.js');
if (!fs.existsSync(src)) { console.error(`setup: hook ${src} not found`); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-check-command-pointer-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
for (const f of ['lib-state.js', 'lang-drift.js']) fs.copyFileSync(path.join(hooks, f), path.join(work, f));
const hook = path.join(work, 'stop-check.js');
fs.copyFileSync(src, hook);

const RO = 'hai să vedem ce mai avem de făcut';
const EN = 'what is left to do here';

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

const HIT = 'block: command pointer:';
const cases = [
    ['the sentence that caused the rule', RO, 'După repornire, setezi `agent.ghUser` în cele două proiecte, cu comenzile date mai devreme.', HIT],
    ['rulează comanda de sus', RO, 'Totul e pregătit. Rulează comanda de sus și spune-mi ce afișează.', HIT],
    ['the block is in the same reply, far from the ask', RO, 'Comanda:\n\n```\nnode x.js\n```\n\nUrmează explicațiile.\n\nAcum rulezi comanda de mai sus.', HIT],
    ['comanda de la punctul 1', RO, 'Acum rulezi comanda de la punctul 1.', HIT],
    ['without diacritics', RO, 'Folosesti comenzile din mesajul anterior.', HIT],
    ['in a list item', RO, 'Pașii tăi:\n\n1. Aplici comanda anterioară.\n2. Repornești aplicația.', HIT],
    ['English: run the command above', EN, 'All set. Run the command above and paste the output.', HIT],
    ['English: commands from my previous message', EN, 'Then use the commands from my previous message.', HIT],
    ['the command stands next to the ask', RO, 'Rulează comanda asta:\n\n```\nnode install.js\n```\n', 'pass'],
    ['comanda de mai jos', RO, 'Rulezi comanda de mai jos:\n\n```\nnode install.js\n```\n', 'pass'],
    ['a mention, nothing to run', RO, 'Comanda de mai sus a șters trei fișiere vechi din dosar.', 'pass'],
    ['told not to run it', RO, 'Nu mai rulezi comanda de mai sus: fișierele sunt deja la zi.', 'pass'],
    ['verb and pointer in different sentences', RO, 'Rulezi testele când vrei. Comanda de mai sus a fost doar un exemplu pentru tine.', 'pass'],
    ['quoted wording', RO, 'Regula oprește formulări ca „rulează comanda de mai sus” din răspunsuri.', 'pass'],
    ['a "> " quote line', RO, 'Nota spune:\n\n> Rulează comanda de mai sus.\n\nAtât scrie în ea.', 'pass'],
    ['inside a code block', RO, 'Textul din fișier este:\n\n```\nRulează comanda de mai sus.\n```\n', 'pass'],
    ['English mention', EN, 'The command above deleted three old files.', 'pass'],
    ['stop_hook_active', RO, 'Acum rulezi comanda de mai sus.', 'pass', { stop_hook_active: true }],
];

let fail = 0;
console.log(`hook: ${src}`);
for (const [name, user, final, want, extra] of cases) {
    const got = run(user, final, extra);
    const ok = got.startsWith(want);
    if (!ok) fail++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(50)} want ${want.padEnd(24)} got ${got}`);
}
console.log(`Result: ${cases.length - fail} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
