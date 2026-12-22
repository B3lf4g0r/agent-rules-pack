#!/usr/bin/env node
'use strict';
// Cases for lang-gate.js, in the main session and in subagents.
// In a subagent the hook gets the MAIN session's transcript_path, so the main session's last line must not deny the
// agent's calls (its own text reaches the user only through the main session's report).
//
// lang-gate.js judges a progress line in the first call after the line reaches the transcript. So each case runs
// the hook twice, as Claude Code would: once on a transcript holding only the Romanian user message (the hook records
// where the transcript ends), then again after the assistant's text / thinking and a tool_use were appended. The
// second call's decision is checked. A tool description is judged in the call itself.
//
//   node lang-gate-subagent.js                 the pack's hook (../core/hooks)
//   node lang-gate-subagent.js --hook <file>   another copy (run next to the pack's lang-drift.js / lib-state.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hooks = path.join(__dirname, '..', 'core', 'hooks');
const argHook = process.argv.indexOf('--hook');
const src = argHook > 0 ? path.resolve(process.argv[argHook + 1]) : path.join(hooks, 'lang-gate.js');
if (!fs.existsSync(src)) { console.error(`setup: hook ${src} not found`); process.exit(2); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lang-gate-subagent-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
// the hook requires ./lib-state and ./lang-drift: run the tested copy beside the pack's ones
for (const f of ['lib-state.js', 'lang-drift.js']) fs.copyFileSync(path.join(hooks, f), path.join(work, f));
const hook = path.join(work, 'lang-gate.js');
fs.copyFileSync(src, hook);
const env = { ...process.env, LANG_GATE_STATE_DIR: path.join(work, 'state') };

const RO_USER = 'da, lansează agenții și vezi ce iese';
const TEXT = {
    Romanian: 'Pornesc cei cinci agenți; fiecare scrie un fișier în proposed.',
    Spanish: 'Los tests pasan (84) y pint y phpstan están limpios; como el cambio toca tenancy…',
    German: 'Die Tests sind grün und der Build ist fertig, jetzt bleibt nur noch das Review.',
    Greek: 'Η δομή είναι η αναμενόμενη, οπότε συνεχίζω.',
    English: 'While the batches run, I\'ll check myself which project copies of the seeded rules match the canonical templates.',
};

let n = 0;
const user = (content) => ({ type: 'user', message: { role: 'user', content } });
// three "!" commands: two entries each, stored as user messages
const BANGS = Array(3).fill([user('<bash-input>node build.js</bash-input>'), user('<bash-stdout>Done. Restart the app.</bash-stdout><bash-stderr></bash-stderr>')]).flat();
const jsonl = (lines) => lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
function run(input) {
    const p = spawnSync(process.execPath, [hook], { input: JSON.stringify(input), encoding: 'utf8', env });
    if (p.status !== 0) return `exit ${p.status}: ${p.stderr}`;
    const out = p.stdout.trim();
    if (!out) return 'allow';
    try { return JSON.parse(out).hookSpecificOutput.permissionDecision; } catch (e) { return `bad output: ${out}`; }
}
// `updates`: a progress line stored as a thinking block shown as an "updates" line (thinkingDisplay), in its own entry
// `extra`: fields of the second call's input (agent_id, tool_name, tool_input)
// `before`: entries already in the transcript at the first call; `late`: entries added between the two calls
function scenario({ text = '', thinking = '', updates = '', before = [], late = [] }, extra = {}) {
    const file = path.join(work, `t${++n}.jsonl`);
    const base = { session_id: `s${n}`, transcript_path: file, cwd: work, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'C:/x.md' } };
    fs.writeFileSync(file, jsonl([user(RO_USER), ...before]));
    run({ ...base, tool_use_id: 'toolu_0' });
    const content = [];
    if (thinking) content.push({ type: 'thinking', thinking });
    if (text) content.push({ type: 'text', text });
    content.push({ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { description: 'Redactează paginile', prompt: 'x' } });
    const lines = [...late];
    if (updates) lines.push({ type: 'assistant', thinkingDisplay: 'updates', message: { role: 'assistant', content: [{ type: 'thinking', thinking: updates }] } });
    lines.push({ type: 'assistant', message: { role: 'assistant', content } });
    fs.appendFileSync(file, jsonl(lines));
    return run({ ...base, tool_use_id: 'toolu_2', ...extra });
}
const agent = { agent_id: 'a0518e7e96c444979', agent_type: 'general-purpose' };

const cases = [];
// 1. main session: drift is caught, Romanian passes
for (const [lang, text] of Object.entries(TEXT)) cases.push([`main, progress line in ${lang}`, () => scenario({ text }), lang === 'Romanian' ? 'allow' : 'deny']);
cases.push(['main, Spanish tool description', () => scenario({ text: TEXT.Romanian }, { tool_name: 'Bash', tool_input: { command: 'ls', description: 'Ahora reviso los archivos del proyecto' } }), 'deny']);
cases.push(['main, Greek visible thinking', () => scenario({ text: TEXT.Romanian, thinking: TEXT.Greek }), 'deny']);
cases.push(['main, English thinking (normal)', () => scenario({ text: TEXT.Romanian, thinking: TEXT.English }), 'allow']);
// a thinking block shown as an "updates" line is a progress line: English is drift there
cases.push(['main, English "updates" line', () => scenario({ updates: TEXT.English }), 'deny']);
cases.push(['main, Romanian "updates" line', () => scenario({ updates: TEXT.Romanian }), 'allow']);
// "!" commands do not hide that the user writes Romanian, whether they came before the first call or between calls
cases.push(['main, English line, "!" before', () => scenario({ text: TEXT.English, before: BANGS }), 'deny']);
cases.push(['main, English line, "!" between calls', () => scenario({ text: TEXT.English, late: BANGS }), 'deny']);
cases.push(['main, Romanian line after "!"', () => scenario({ text: TEXT.Romanian, late: BANGS }), 'allow']);
// a "!" still starts a new turn: the reply before it was judged by stop-check.js and is not judged again
cases.push(['main, English reply before a "!"', () => scenario({ text: TEXT.Romanian, late: [{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: TEXT.English }] } }, ...BANGS] }), 'allow']);
// 2. subagent: the main transcript's line is not the agent's; its own English is normal
for (const lang of ['English', 'Spanish', 'Romanian']) cases.push([`subagent, main line in ${lang}`, () => scenario({ text: TEXT[lang] }, agent), 'allow']);
cases.push(['subagent, English tool description', () => scenario({ text: TEXT.Romanian }, { ...agent, tool_name: 'Bash', tool_input: { command: 'ls', description: 'List the files in the proposed folder' } }), 'allow']);
// 3. the first call of a session deletes session state unused for over 30 days, and nothing else in the folder
cases.push(['old session state deleted, the rest kept', () => {
    const dir = path.join(work, 'state');
    fs.mkdirSync(dir, { recursive: true });
    const old = ['lang-gate-old.json', 'last-prompt-old.txt', 'ctx-warned-old.txt'];
    const kept = ['lang-gate-counter.json', 'other-old.json', 'lang-gate-recent.json'];
    for (const f of [...old, ...kept]) {
        fs.writeFileSync(path.join(dir, f), '{}');
        const days = f.includes('recent') ? 29 : 31;
        fs.utimesSync(path.join(dir, f), new Date(), new Date(Date.now() - days * 86400000));
    }
    scenario({ text: TEXT.Romanian });
    const there = (f) => fs.existsSync(path.join(dir, f));
    return `old left: ${old.filter(there).length}, kept: ${kept.filter(there).length}`;
}, 'old left: 0, kept: 3']);

let fail = 0;
console.log(`hook: ${src}`);
for (const [name, fn, want] of cases) {
    const got = fn();
    const ok = got === want;
    if (!ok) fail++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(40)} want ${want.padEnd(5)} got ${got}`);
}
console.log(`Result: ${cases.length - fail} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
