#!/usr/bin/env node
'use strict';
// Checks for core/ops/recall.js on one small session in a throwaway config folder.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const script = path.join(__dirname, '..', 'core', 'ops', 'recall.js');
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'recall-test-'));
process.on('exit', () => fs.rmSync(cfg, { recursive: true, force: true }));
const dir = path.join(cfg, 'projects', 'proj-a');
fs.mkdirSync(dir, { recursive: true });
const entry = (type, content, day) => JSON.stringify({ type, sessionId: 's1', timestamp: `2026-01-0${day}T10:00:00Z`, message: { role: type, content } });
// The snippet starts 106 characters before the hit: here exactly at the password, after its "parola:".
const secret = 'hunterdoi';
const cut = `inainte de asta parola: ${secret}${' x'.repeat(200)}`.slice(0, 24 + 105);
fs.writeFileSync(path.join(dir, 's1.jsonl'), [
  entry('user', `${cut} marcaj la final`, 1),
  entry('assistant', [{ type: 'text', text: 'Migrația a fost făcută.' }], 2),
].join('\n') + '\n');

function recall(...args) {
  const p = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: cfg } });
  assert.strictEqual(p.status, 0, p.stderr);
  return p.stdout;
}
let ok = 0;
function check(name, cond, detail) { assert.ok(cond, `${name}\n${detail}`); console.log(`OK   ${name}`); ok++; }

let out = recall('migratia', 'facuta');
check('finds a message whatever its diacritics', /hits: 1 /.test(out) && /\| agent/.test(out), out);
out = recall('migratia', '--who', 'user');
check('--who limits the search', /hits: 0 /.test(out), out);
out = recall('marcaj');
check('a password cut from its keyword stays hidden', /hits: 1 /.test(out) && /marcaj/.test(out) && !out.includes(secret), out);
console.log(`Result: ${ok} OK, 0 FAIL`);
