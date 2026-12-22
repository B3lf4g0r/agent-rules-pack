#!/usr/bin/env node
'use strict';
// Checks for core/hooks/seed-project-memory.sh in a throwaway HOME: notes are copied and updated, and a line of the
// user's in MEMORY.md is never lost, also when the file does not end with a newline.
//
//   node tests/seed-memory.js
// Bash: $GUARD_BASH, else Git Bash on Windows (plain "bash" there may be WSL's), else bash on PATH.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hook = path.join(__dirname, '..', 'core', 'hooks', 'seed-project-memory.sh').replace(/\\/g, '/');
const bash = process.env.GUARD_BASH
  || (process.platform === 'win32'
    ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find((p) => fs.existsSync(p))
    : 'bash');
if (!bash) { console.error('setup: Git Bash not found; set GUARD_BASH'); process.exit(2); }

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-memory-'));
process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
const tpl = path.join(home, '.claude', 'memory-templates');
const project = path.join(home, '.claude', 'projects', 'p');
const mem = path.join(project, 'memory');
const index = path.join(mem, 'MEMORY.md');
fs.mkdirSync(tpl, { recursive: true });
fs.mkdirSync(mem, { recursive: true });
fs.writeFileSync(path.join(tpl, 'one.md'), 'note one\n');
fs.writeFileSync(path.join(tpl, 'two.md'), 'note two\n');
fs.writeFileSync(path.join(tpl, 'index-lines.txt'), 'one.md|- [One](one.md): first\ntwo.md|- [Two](two.md): second\n');

function session() {
  const input = JSON.stringify({ session_id: 's', transcript_path: path.join(project, 's.jsonl'), hook_event_name: 'SessionStart' });
  const p = spawnSync(bash, [hook], { input, encoding: 'utf8', env: { ...process.env, HOME: home.replace(/\\/g, '/') } });
  assert.strictEqual(p.status, 0, p.stderr);
  return JSON.parse(p.stdout).hookSpecificOutput.additionalContext;
}
let ok = 0;
function check(name, cond, detail) { assert.ok(cond, `${name}\n${detail}`); console.log(`OK   ${name}`); ok++; }
const lines = () => fs.readFileSync(index, 'utf8').split('\n');

fs.writeFileSync(index, '- [Mine](mine.md): my own note'); // no newline at the end
let ctx = session();
check('notes copied and named', fs.existsSync(path.join(mem, 'one.md')) && /Seeded.*one\.md/.test(ctx), ctx);
check('own last line without a newline stays on its own line', lines()[0] === '- [Mine](mine.md): my own note' && lines()[1] === '- [One](one.md): first', lines().join('\n'));
const first = fs.readFileSync(index, 'utf8');
session();
check('second session changes nothing', fs.readFileSync(index, 'utf8') === first, lines().join('\n'));

fs.writeFileSync(path.join(mem, 'one.md'), 'edited in the project\n');
fs.writeFileSync(index, first.replace('first', 'older text'));
ctx = session();
check('a differing copy and its index line follow the template', fs.readFileSync(path.join(mem, 'one.md'), 'utf8') === 'note one\n' && fs.readFileSync(index, 'utf8') === first && /Updated.*one\.md/.test(ctx), lines().join('\n'));
console.log(`Result: ${ok} OK, 0 FAIL`);
