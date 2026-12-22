#!/usr/bin/env node
'use strict';
// Checks for the fit-audit skill's scripts and core/ops/extract-history.js, on small fixtures in a temp folder:
// catalog.js builds the catalog, merge.js ranks good findings (exit 0) and refuses bad ones (exit 1),
// extract-history.js counts a session and hides an e-mail address in the prompt extract.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const core = path.join(__dirname, '..', 'core');
const scripts = path.join(core, 'skills', 'fit-audit', 'scripts');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-audit-test-'));
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
let ok = 0;
function check(name, cond, detail) {
  assert.ok(cond, `${name}\n${detail || ''}`);
  console.log(`OK  ${name}`);
  ok++;
}

try {
  // catalog.js: one row per skill folder, a "|" in a description becomes "/"
  const up = path.join(tmp, 'upstream');
  w(path.join(up, 'alpha', 'SKILL.md'), '---\nname: alpha\ndescription: Use when a | b\n---\n');
  w(path.join(up, 'beta', 'SKILL.md'), '---\nname: beta\ndescription: |\n  Use when\n  two lines\n---\n');
  w(path.join(up, 'not-a-skill', 'README.md'), 'x');
  const catalog = path.join(tmp, 'catalog.md');
  let r = run(path.join(scripts, 'catalog.js'), up, catalog);
  const cat = fs.existsSync(catalog) ? fs.readFileSync(catalog, 'utf8') : '';
  check('catalog.js: exit 0, two rows', r.status === 0 && /^\| 1 \| alpha \| Use when a \/ b \|$/m.test(cat) && /^\| 2 \| beta \| Use when two lines \|$/m.test(cat), r.stdout + r.stderr + cat);

  // merge.js on good findings: score = mean fit x mean benefit, highest first
  const table = (rows) => `## Slice\nx\n\n## Scores\n\n| # | Skill | Fit | Benefit | Already has? | Evidence |\n|---|---|---|---|---|---|\n${rows}\n\n## Top 5 for this slice\nx\n`;
  const good = path.join(tmp, 'good');
  w(path.join(good, 'one.md'), table('| 1 | alpha | 4 | 3 | no | read x:1 |\n| 2 | beta | 2 | 1 | review | read y:2 |'));
  w(path.join(good, 'two.md'), table('| 1 | alpha | 4 | 5 | no | read x:3 |\n| 2 | beta | 2 | 1 | no | read y:4 |'));
  const ranking = path.join(tmp, 'ranking.md');
  r = run(path.join(scripts, 'merge.js'), good, catalog, ranking);
  const rank = fs.existsSync(ranking) ? fs.readFileSync(ranking, 'utf8') : '';
  check('merge.js: good findings, exit 0, alpha first with score 16', r.status === 0 && /^\| 1 \| alpha \| 4 \| 4 \| 16 \| 4\/3 · 4\/5 \| — \|$/m.test(rank) && /^\| 2 \| beta \| 2 \| 1 \| 2 \| 2\/1 · 2\/1 \| review \|$/m.test(rank), r.stdout + rank);

  // merge.js on bad findings: a range instead of an integer, a missing row
  const bad = path.join(tmp, 'bad');
  w(path.join(bad, 'one.md'), table('| 1 | alpha | 4 | 2-3 | no | read x:1 |'));
  r = run(path.join(scripts, 'merge.js'), bad, catalog, path.join(tmp, 'ranking-bad.md'));
  check('merge.js: bad findings, exit 1, bad row and missing row named', r.status === 1 && /bad row/.test(r.stdout) && /missing beta/.test(r.stdout), r.stdout);

  // extract-history.js: counts the prompt and the skill call, hides the e-mail address
  const projects = path.join(tmp, 'projects');
  const lines = [
    { type: 'user', sessionId: 's1', timestamp: '2026-01-05T10:00:00Z', message: { role: 'user', content: 'mail the report to someone@example.org please' } },
    { type: 'assistant', sessionId: 's1', timestamp: '2026-01-05T10:00:05Z', message: { id: 'm1', model: 'test-model', role: 'assistant', usage: { input_tokens: 3, output_tokens: 2 }, content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'fit-audit' } }] } },
    ...['DB_PASSWORD=hunterdoi php artisan migrate', 'export DB_PASSWORD=hunterdoi', "$env:DB_PASSWORD='hunterdoi'; php artisan migrate", 'mysql -phunterdoi shop']
      .map((command, i) => ({ type: 'assistant', sessionId: 's1', timestamp: '2026-01-05T10:01:00Z', message: { id: `c${i}`, role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } })),
  ];
  w(path.join(projects, 'proj-a', 's1.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const hist = path.join(tmp, 'history');
  r = run(path.join(core, 'ops', 'extract-history.js'), projects, hist);
  const promptFile = path.join(hist, 'prompts', 'proj-a.txt');
  const prompts = fs.existsSync(promptFile) ? fs.readFileSync(promptFile, 'utf8') : '';
  const summary = fs.existsSync(path.join(hist, 'summary.json')) ? JSON.parse(fs.readFileSync(path.join(hist, 'summary.json'), 'utf8')) : { projects: {} };
  const pa = summary.projects['proj-a'] || {};
  check('extract-history.js: exit 0, one prompt, skill counted', r.status === 0 && pa.userPrompts === 1 && pa.sessions === 1 && JSON.stringify(pa.skills) === '[["fit-audit",1]]', r.stdout + r.stderr + JSON.stringify(pa));
  check('extract-history.js: e-mail address hidden in the prompt extract', prompts.includes('[hidden]') && !prompts.includes('someone@example.org'), prompts);
  const written = ['summary.json', 'summary.md'].map((f) => fs.readFileSync(path.join(hist, f), 'utf8')).join('\n');
  check('extract-history.js: a password in a command is not written', !written.includes('hunterdoi') && written.includes('php artisan'), JSON.stringify(pa.bashHeads));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`Result: ${ok} OK`);
