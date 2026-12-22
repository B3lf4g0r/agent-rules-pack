#!/usr/bin/env node
'use strict';
// "user did" cases for stop-check.js (memory note write-down-what-the-user-did). When the user's message reports
// something they did themselves ("am rulat sql-ul", "am făcut merge", "am dat push"), the turn must hold a Write or an
// Edit (the fact written to a file); otherwise the hook blocks once with a reason starting `user did:`. The check
// reads the user's words, not the model's, so a rephrased reply does not get past it.
// Each case writes a fake transcript of one turn (the user's message, optional tool calls, the final reply in
// Romanian), runs the hook with stdin JSON as Claude Code sends it at Stop, and checks block / pass.
//
//   node stop-check-user-did.js                 the pack's hook (../core/hooks)
//   node stop-check-user-did.js --hook <file>   another copy (run next to the pack's lang-drift.js / lib-state.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hooks = path.join(__dirname, '..', 'core', 'hooks');
const argHook = process.argv.indexOf('--hook');
const src = argHook > 0 ? path.resolve(process.argv[argHook + 1]) : path.join(hooks, 'stop-check.js');
if (!fs.existsSync(src)) { console.error(`setup: hook ${src} not found`); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-check-user-did-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
for (const f of ['lib-state.js', 'lang-drift.js']) fs.copyFileSync(path.join(hooks, f), path.join(work, f));
const hook = path.join(work, 'stop-check.js');
fs.copyFileSync(src, hook);

const REPLY = 'Codul urcă acum pe live, apoi vine verificarea paginilor.';
const NOTED = 'Scris în temp/livrare/state.md. Codul urcă acum pe live.';

let n = 0;
const asst = (content) => ({ type: 'assistant', message: { role: 'assistant', content } });
const result = (id, content) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
// one turn: the user's message, the tool calls (`tools`: [name, input] pairs) with their results, then `final`
// `notices`: task notifications stored as user entries before the final reply
function run(user, tools, final, extra = {}, notices = []) {
    const file = path.join(work, `t${++n}.jsonl`);
    const lines = [{ type: 'user', message: { role: 'user', content: user } }];
    tools.forEach(([name, input], i) => {
        const id = `toolu_ud_${i + 1}`;
        lines.push(asst([{ type: 'tool_use', id, name, input }]));
        lines.push(result(id, 'ok'));
    });
    for (const t of notices) lines.push({ type: 'user', message: { role: 'user', content: `<task-notification>\n${t}\n</task-notification>` } });
    lines.push(asst([{ type: 'text', text: final }]));
    fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const input = { session_id: 's', transcript_path: file, cwd: work, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: final, ...extra };
    const p = spawnSync(process.execPath, [hook], { input: JSON.stringify(input), encoding: 'utf8' });
    if (p.status !== 0) return `exit ${p.status}: ${p.stderr}`;
    const out = p.stdout.trim();
    if (!out) return 'pass';
    try { const j = JSON.parse(out); return j.decision === 'block' ? 'block: ' + String(j.reason).replace(/^stop-check:\n- /, '').slice(0, 60) : out; } catch (e) { return `bad output: ${out}`; }
}

const WRITE = ['Write', { file_path: 'C:/work/app/temp/livrare/state.md', content: '- 18:18: „am rulat sql-ul”' }];
const EDIT = ['Edit', { file_path: 'C:/work/app/docs/STATUS.md', old_string: 'a', new_string: 'b' }];
const PASTED = '<pasted_content id="7ba8">\n# Handoff\n2. "nu esti in stare" (he had said "am rulat sql-ul"): **done**.\n</pasted_content id="7ba8">';
const GIT = ['Bash', { command: 'git -C /c/work/app status --short', description: 'Arată starea depozitului' }];
const cases = [
    ['"am rulat sql-ul", no file written', () => run('am rulat sql-ul', [], REPLY), 'block: user did:'],
    ['"am rulat sql-ul", a Write in the turn', () => run('am rulat sql-ul', [WRITE], NOTED), 'pass'],
    ['"am rulat sql-ul", an Edit in the turn', () => run('am rulat sql-ul', [EDIT], NOTED), 'pass'],
    ['"am rulat sql-ul", only a Bash call', () => run('am rulat sql-ul', [GIT], REPLY), 'block: user did:'],
    ['"ti`am si scris ca am rulat sql" (typed casually)', () => run('daca te uiti atent, ti`am si scris ca am rulat sql', [], REPLY), 'block: user did:'],
    ['"am făcut merge la PR"', () => run('am făcut merge la PR, mergi mai departe', [], REPLY), 'block: user did:'],
    ['"am dat push pe production"', () => run('am dat push pe production', [GIT], REPLY), 'block: user did:'],
    ['"l-am șters din panou"', () => run('l-am șters din panou', [], REPLY), 'block: user did:'],
    ['negated: "nu am rulat încă sql-ul"', () => run('nu am rulat încă sql-ul', [], REPLY), 'pass'],
    ['negated: "n-am rulat sql-ul"', () => run('n-am rulat sql-ul', [], REPLY), 'pass'],
    ['a question about the model: "ai rulat testele?"', () => run('ai rulat testele?', [], REPLY), 'pass'],
    ['not a state fact: "am făcut o greșeală în mesaj"', () => run('am făcut o greșeală în mesaj, citește din nou', [], REPLY), 'pass'],
    ['session-only: "ti`am adaugat folderele"', () => run('ti`am adaugat folderele', [], REPLY), 'pass'],
    ['plain go-ahead: "da"', () => run('da', [], REPLY), 'pass'],
    ['stop_hook_active true', () => run('am rulat sql-ul', [], REPLY, { stop_hook_active: true }), 'pass'],
    // a pasted note quoting an earlier "am rulat sql-ul" must not block every reply of the session
    ['pasted note quoting "am rulat sql-ul"', () => run(PASTED, [], REPLY), 'pass'],
    ['pasted note plus the user\'s own "am rulat sql-ul"', () => run(PASTED + '\nam rulat sql-ul', [], REPLY), 'block: user did:'],
    // a background task's notification is not the user's word, nor one of the three turns that hold the evidence
    ['a subagent\'s report saying "am rulat testele"', () => run('verifică pagina', [GIT], REPLY, {}, ['am rulat testele']), 'pass'],
    ['claim after three notifications, tool ran before them', () => run('verifică pagina', [GIT], 'Verificările trec.',{}, ['a', 'b', 'c']), 'pass'],
    ['claim after three notifications, no tool at all', () => run('verifică pagina', [], 'Verificările trec.',{}, ['a', 'b', 'c']), 'block: claim without evidence'],
    // words that begin or end with a Romanian letter, which `\b` does not count as one
    ['claim with diacritics: "funcționează"', () => run('verifică pagina', [], 'Pagina funcționează.'), 'block: claim without evidence'],
    ['conditional: "funcționează doar dacă"', () => run('verifică pagina', [], 'Pagina funcționează doar dacă rulezi migrarea.'), 'pass'],
    ['apology with diacritics: "îmi pare rău"', () => run('verifică pagina', [GIT], 'Greșeala e la mine, îmi pare rău.'), 'block: promise/apology'],
    ['apology with diacritics: "scuză-mă"', () => run('verifică pagina', [GIT], 'Pagina e alta, scuză-mă.'), 'block: promise/apology'],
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
