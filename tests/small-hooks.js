#!/usr/bin/env node
'use strict';
// Checks for the small hooks: resume-check.js, post-compact.js, post-edit.js, large-read.js and branch-guard.php, each
// fed hook input JSON in a throwaway HOME. The branch-guard cases need php, the shellcheck finding needs shellcheck;
// without them those cases are skipped.
//
//   node tests/small-hooks.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const hooks = path.join(__dirname, '..', 'core', 'hooks');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'small-hooks-'));
process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
const env = { ...process.env, HOME: home, USERPROFILE: home };
for (const k of ['CLAUDE_PROJECT_DIR', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k];

function run(cmd, args, input, extra = {}) {
  const p = spawnSync(cmd, args, { input: JSON.stringify(input), encoding: 'utf8', env: { ...env, ...extra } });
  assert.strictEqual(p.status, 0, `${args[0]}: exit ${p.status} ${p.stderr}`);
  return p.stdout.trim() ? JSON.parse(p.stdout) : null;
}
const node = (file, input, extra) => run(process.execPath, [path.join(hooks, file)], input, extra);
let ok = 0;
function check(name, cond, detail) { assert.ok(cond, `${name}\n${JSON.stringify(detail)}`); console.log(`OK   ${name}`); ok++; }

// --- resume-check.js
const transcript = path.join(home, 't.jsonl');
function resume(session, tokens, hoursAgo) {
  const timestamp = new Date(Date.now() - hoursAgo * 3600000).toISOString();
  fs.writeFileSync(transcript, `${JSON.stringify({ type: 'assistant', timestamp, message: { usage: { input_tokens: tokens } } })}\n`);
  const out = node('resume-check.js', { session_id: session, transcript_path: transcript });
  return out ? out.hookSpecificOutput.additionalContext : '';
}
let r = resume('a', 1000, 0.1);
check('resume-check: small, recent session is silent', r === '', r);
r = resume('b', 1000, 5);
check('resume-check: a 5 h pause suggests a handoff', /resumed after 5\.0 h/.test(r), r);
r = resume('c', 350000, 0.1);
check('resume-check: 350k tokens warns', /about 350k tokens/.test(r), r);
r = resume('c', 360000, 0.1);
check('resume-check: warns once per step', r === '', r);

// --- post-compact.js
const project = path.join(home, 'project');
fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
const start = (source) => { const o = node('post-compact.js', { source, cwd: project }); return o ? o.hookSpecificOutput.additionalContext : ''; };
r = start('startup');
check('post-compact: startup without STATUS.md is silent', r === '', r);
r = start('compact');
check('post-compact: compaction repeats the language rule', /Reply in the language/.test(r), r);
fs.writeFileSync(path.join(project, 'docs', 'STATUS.md'), `next step: tests\n${'x'.repeat(4000)}`);
r = start('startup');
check('post-compact: startup adds STATUS.md, cut when long', /next step: tests/.test(r) && /cut at 3000/.test(r), r.slice(0, 200));

// --- post-edit.js
const bad = path.join(home, 'bad.sh');
fs.writeFileSync(bad, '#!/bin/sh\nif true; then\n');
const edit = (file, extra) => node('post-edit.js', { tool_name: 'Write', tool_input: { file_path: file } }, extra);
r = edit(transcript);
check('post-edit: a file that is not .sh is silent', r === null, r);
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH');
r = edit(bad, { [pathKey]: home });
check('post-edit: silent without shellcheck', r === null, r);
if (!spawnSync('shellcheck', ['--version']).error) {
  r = edit(bad);
  check('post-edit: a syntax error comes back', r && r.decision === 'block' && /bad\.sh/.test(r.reason), r);
} else console.log('SKIP post-edit finding: shellcheck not installed');

// --- large-read.js
const text = (name, lines) => { const f = path.join(home, name); fs.writeFileSync(f, 'x\n'.repeat(lines)); return f; };
const big = text('big.txt', 1001);
const read = (file, input = {}, extra = {}) => node('large-read.js', { tool_name: 'Read', cwd: home, tool_input: { file_path: file, ...input }, ...extra });
r = read(big);
check('large-read: a whole read over 1000 lines is refused and names the agent', r
  && r.hookSpecificOutput.permissionDecision === 'deny' && /1001 lines/.test(r.hookSpecificOutput.permissionDecisionReason)
  && /haiku-worker/.test(r.hookSpecificOutput.permissionDecisionReason), r);
r = read('big.txt');
check('large-read: a relative path is read from cwd', r && r.hookSpecificOutput.permissionDecision === 'deny', r);
r = read(big, {}, { agent_id: 'a1', agent_type: 'haiku-worker' });
check('large-read: the same read inside a subagent passes', r === null, r);
r = read(big, { offset: 1, limit: 100 });
check('large-read: a read by range passes', r === null, r);
r = read(text('limit.txt', 1000));
check('large-read: exactly 1000 lines passes', r === null, r);
const binary = path.join(home, 'image.png');
fs.writeFileSync(binary, Buffer.concat([Buffer.from([0x89, 0x50, 0]), Buffer.from('\n'.repeat(2000))]));
r = read(binary);
check('large-read: a binary file passes', r === null, r);
const pdf = path.join(home, 'doc.pdf');
fs.writeFileSync(pdf, `%PDF-1.4\n${'x\n'.repeat(2000)}`);
r = read(pdf);
check('large-read: a PDF passes', r === null, r);
r = read(path.join(home, 'missing.txt'));
check('large-read: a missing file is left to Read', r === null, r);

// --- branch-guard.php
if (!spawnSync('php', ['-v']).error) {
  const repo = path.join(home, 'repo');
  const git = (...a) => { const p = spawnSync('git', ['-C', home, ...a], { encoding: 'utf8', env }); assert.strictEqual(p.status, 0, p.stderr); };
  git('init', '-q', '-b', 'main', repo);
  const guard = (file) => run('php', [path.join(hooks, 'branch-guard.php'), repo], { tool_name: 'Edit', tool_input: { file_path: file } });
  r = guard(path.join(repo, 'a.txt'));
  check('branch-guard: an edit on main is refused', r && r.hookSpecificOutput.permissionDecision === 'deny', r);
  r = guard(path.join(repo, 'temp', 'a.txt'));
  check('branch-guard: temp/ passes', r === null, r);
  r = guard(path.join(home, 'elsewhere.txt'));
  check('branch-guard: a file outside the repo passes', r === null, r);
  git('-C', repo, 'symbolic-ref', 'HEAD', 'refs/heads/feat/x');
  r = guard(path.join(repo, 'a.txt'));
  check('branch-guard: a work branch passes', r === null, r);
} else console.log('SKIP branch-guard: php not installed');

console.log(`Result: ${ok} OK, 0 FAIL`);
