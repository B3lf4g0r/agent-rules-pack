#!/usr/bin/env node
'use strict';
// Regression harness for memory-guard.rules.
//
// Feeds every case in cases.js to memory-guard.sh the way Claude Code does (bash, one PreToolUse JSON object on
// stdin, compact JSON, cwd and tool as Claude Code reports them, the hook started in the case's working directory)
// and prints: case | expected | actual | OK/FAIL. The hook gets a throwaway HOME under the system temp folder holding
// copies of the rules files, so the real ~/.claude is never read or written.
//
//   node run.js                       the pack's hook and rules (../core/hooks)
//   node run.js --rules <file>        another copy of memory-guard.rules
//   node run.js --hook <file>         another copy of memory-guard.sh
//   node run.js --rule credFile,tag   only these rule keys
//   node run.js --fails               table shows FAIL rows only
//   node run.js --md <file>           also writes the table as Markdown
//   node run.js --jobs 4              parallel hook runs (default 4; a case that times out is rerun alone)
// Before the cases, every scope and regex of the rules under test and of memory-guard-tools.rules is compiled with
// grep -E: one it rejects is a FAIL (the hook stops every call that file governs until the line is fixed).
// Exit code: 0 all OK, 1 at least one FAIL (a rule with no key in cases.js counts as one), 2 setup error.
// Bash: $GUARD_BASH, else Git Bash on Windows (plain "bash" there may be WSL's), else bash on PATH.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { RULES, CWD, cases: buildCases } = require('./cases.js');

function die(msg) { console.error(`run.js: ${msg}`); process.exit(2); }

// --- arguments
const args = { jobs: 4 };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  const val = () => { if (i + 1 >= process.argv.length) die(`${a} needs a value`); return process.argv[++i]; };
  if (a === '--rules') args.rules = path.resolve(val());
  else if (a === '--hook') args.hook = path.resolve(val());
  else if (a === '--rule') args.only = new Set(val().split(','));
  else if (a === '--md') args.md = path.resolve(val());
  else if (a === '--jobs') args.jobs = Math.max(1, parseInt(val(), 10) || 4);
  else if (a === '--fails') args.fails = true;
  else die(`unknown argument ${a}`);
}

const fwd = (p) => p.replace(/\\/g, '/');
const packHooks = path.join(__dirname, '..', 'core', 'hooks');
const hook = args.hook || path.join(packHooks, 'memory-guard.sh');
const rulesFile = args.rules || path.join(packHooks, 'memory-guard.rules');
const toolsRulesFile = path.join(packHooks, 'memory-guard-tools.rules');
if (!fs.existsSync(hook)) die(`hook not found: ${hook}`);
if (!fs.existsSync(rulesFile)) die(`rules not found: ${rulesFile}`);

const bash = process.env.GUARD_BASH
  || (process.platform === 'win32'
    ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find((p) => fs.existsSync(p))
    : 'bash');
if (!bash) die('Git Bash not found; set GUARD_BASH');

// The hook reads $HOME/.claude/hooks/memory-guard*.rules: a throwaway HOME holds copies of the files under test.
const hookHome = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-run-'));
const homeHooks = path.join(hookHome, '.claude', 'hooks');
fs.mkdirSync(homeHooks, { recursive: true });
fs.copyFileSync(rulesFile, path.join(homeHooks, 'memory-guard.rules'));
fs.copyFileSync(toolsRulesFile, path.join(homeHooks, 'memory-guard-tools.rules'));
fs.copyFileSync(path.join(__dirname, 'fixtures', 'scripts', 'full-suite.sh'), path.join(hookHome, 'full-suite.sh'));
process.on('exit', () => fs.rmSync(hookHome, { recursive: true, force: true }));

// --- rules: parsed the way memory-guard.sh splits them (" ;; ")
function parseRules(file) {
  const out = [];
  fs.readFileSync(file, 'utf8').split('\n').forEach((raw, idx) => {
    const line = raw.replace(/\r$/, '');
    if (line === '' || line.startsWith('#')) return;
    const parts = line.split(' ;; ');
    if (parts.length < 4) { out.push({ n: out.length + 1, line: idx + 1, bad: true, reason: line }); return; }
    const [scope, re, dec, ...rest] = parts;
    out.push({ n: out.length + 1, line: idx + 1, scope, re, dec, reason: rest.join(' ;; ') });
  });
  return out;
}
const rulesAtStart = fs.readFileSync(rulesFile, 'utf8');
const rules = parseRules(rulesFile);
const warnings = [];
for (const r of rules) {
  if (r.bad) { warnings.push(`line ${r.line}: not 4 fields, the hook will misread it`); continue; }
  const keys = Object.keys(RULES).filter((k) => r.reason.startsWith(RULES[k]));
  if (keys.length > 1) warnings.push(`R${r.n} (line ${r.line}) matches several keys: ${keys.join(', ')}`);
  r.key = keys[0] || null;
}
// A rule with no key has no cases: a FAIL, not a warning.
const uncovered = rules.filter((r) => !r.bad && !r.key);
const byKey = new Map(rules.filter((r) => r.key).map((r) => [r.key, r]));

// --- every regex compiles in grep -E (one bash run; grep on empty input: 1 = fine, 2 = rejected)
function badRegexes(files) {
  const items = [];
  for (const f of files) {
    for (const r of parseRules(f)) {
      if (r.bad) continue;
      const scope = r.scope.replace(/^@(cmd|local) /, '');
      if (scope !== '.') items.push({ f, line: r.line, field: 'cwd regex', re: scope });
      items.push({ f, line: r.line, field: 'regex', re: r.re });
    }
  }
  if (!items.length) return [];
  const script = 'while IFS= read -r re; do grep -Eq -- "$re" </dev/null 2>/dev/null; echo $?; done';
  const p = spawnSync(bash, ['-c', script], { input: `${items.map((x) => x.re).join('\n')}\n`, encoding: 'utf8', windowsHide: true });
  const codes = String(p.stdout || '').trim().split('\n');
  if (p.status !== 0 || codes.length !== items.length) die(`regex check: bash exit ${p.status}, ${codes.length} result(s) for ${items.length} regex(es)`);
  return items.filter((x, i) => codes[i] === '2');
}
const regexFails = badRegexes([rulesFile, toolsRulesFile]);
const label = (key) => { const r = byKey.get(key); return r ? `R${r.n}:${key}` : `R?:${key}`; };

// --- cases
const fxWin = fwd(path.join(__dirname, 'fixtures', 'scripts'));
const fx = fxWin.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);
const fxMnt = fxWin.replace(/^([A-Za-z]):/, (_, d) => `/mnt/${d.toLowerCase()}`);
CWD.HERE = __dirname;
let all = buildCases({ fx, fxWin, fxMnt }).map((c, i) => ({ id: i + 1, ...c }));
if (args.only) all = all.filter((c) => args.only.has(c.rule));

for (const c of all) {
  const r = byKey.get(c.rule);
  if (!RULES[c.rule]) warnings.push(`case ${c.id}: unknown rule key ${c.rule}`);
  else if (!r) warnings.push(`case ${c.id}: rule ${c.rule} is not in ${rulesFile}`);
  c.cwdKey = c.cwd || 'NEUTRAL';
  c.cwdPath = CWD[c.cwdKey];
  if (c.cwdPath === undefined) die(`case ${c.id}: unknown cwd ${c.cwdKey}`);
  c.tool = c.tool || 'Bash';
  if (c.expect) c.expected = c.expect === 'pass' ? 'pass' : `${c.expect.split(':')[0]} ${label(c.expect.split(':')[1])}`;
  else c.expected = c.kind === 'hit' ? `${r ? r.dec : '?'} ${label(c.rule)}` : 'pass';
}

// Coverage: at least 2 hits and 2 near misses per rule.
for (const r of rules) {
  if (!r.key || (args.only && !args.only.has(r.key))) continue;
  const h = all.filter((c) => c.rule === r.key && c.kind === 'hit').length;
  const m = all.filter((c) => c.rule === r.key && c.kind === 'miss').length;
  if (h < 2 || m < 2) warnings.push(`R${r.n}:${r.key} has ${h} hit(s) and ${m} near miss(es); 2 + 2 wanted`);
}

// --- one hook run, as Claude Code starts it
function runHook(c) {
  const input = JSON.stringify({
    session_id: 'guard-tests',
    transcript_path: path.join(hookHome, '.claude', 'projects', 'guard-tests', 'guard-tests.jsonl'),
    cwd: c.cwdPath,
    permission_mode: 'default',
    hook_event_name: 'PreToolUse',
    tool_name: c.tool,
    tool_input: { command: c.cmd, description: c.desc || 'guard case' },
    tool_use_id: `toolu_guard_${c.id}`,
  });
  // example-host stands for a remote machine whose services are its own (the @local rules' exception)
  const env = { ...process.env, CLAUDECODE: '1', CLAUDE_PROJECT_DIR: c.cwdPath, HOME: fwd(hookHome), MEMORY_GUARD_REMOTE_HOSTS: 'example-host' };
  const spawnCwd = fs.existsSync(c.cwdPath) ? c.cwdPath : __dirname;
  return new Promise((resolve) => {
    const p = spawn(bash, [fwd(hook)], { cwd: spawnCwd, env, windowsHide: true });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill(); resolve({ actual: 'TIMEOUT (10 s)', err }); }, 10000);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(t); resolve({ actual: `ERROR ${e.message}`, err }); });
    p.on('close', (code) => {
      clearTimeout(t);
      out = out.trim();
      if (code !== 0) return resolve({ actual: `ERROR exit ${code}`, err, out });
      if (out === '') return resolve({ actual: 'pass', err });
      let j;
      try { j = JSON.parse(out).hookSpecificOutput; } catch { return resolve({ actual: 'ERROR bad JSON', err, out }); }
      const reason = String(j.permissionDecisionReason || '').replace(/^memory-guard: /, '');
      const r = rules.find((x) => x.reason === reason);
      resolve({ actual: `${j.permissionDecision} ${r ? (r.key ? `R${r.n}:${r.key}` : `R${r.n}`) : 'R?'}`, err, out });
    });
    p.stdin.end(input);
  });
}

async function pool(items, n, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const it = items[next++]; Object.assign(it, await fn(it)); }
  }));
}

function show(cmd, max) {
  const s = cmd.replace(/\n/g, '⏎');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

(async () => {
  const t0 = Date.now();
  await pool(all, args.jobs, runHook);
  // A timeout under parallel load is retried once on its own, as Claude Code runs one hook at a time.
  const timedOut = all.filter((c) => c.actual.startsWith('TIMEOUT'));
  for (const c of timedOut) { Object.assign(c, await runHook(c)); c.retried = true; }
  if (timedOut.length) warnings.push(`${timedOut.length} case(s) timed out under parallel load and were rerun alone: ${timedOut.map((c) => c.id).join(', ')}`);
  for (const c of all) c.ok = c.actual === c.expected;
  // The hook rereads the rules for every case: a change during the run mixes two versions.
  const rulesNow = fs.readFileSync(rulesFile, 'utf8');
  if (rulesNow !== rulesAtStart) warnings.unshift(`RULES CHANGED DURING THE RUN (${rulesFile}): results mix two versions, run again`);
  const fails = all.filter((c) => !c.ok);

  console.log(`hook:  ${hook}\nrules: ${rulesFile} (${rules.length} rules)\nbash:  ${bash}\ncases: ${all.length}, ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);
  const rows = (args.fails ? fails : all).map((c) => [
    String(c.id), `${c.kind === 'hit' ? '+' : '-'} ${label(c.rule)}`,
    `${c.tool === 'PowerShell' ? '[PS] ' : ''}${c.cwdKey === 'NEUTRAL' ? '' : `[${c.cwdKey}] `}${show(c.cmd, 64)}`,
    c.expected, c.actual, c.ok ? 'OK' : 'FAIL',
  ]);
  const head = ['#', 'rule (+ hit, - near miss)', 'case', 'expected', 'actual', 'result'];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((x, i) => x.padEnd(w[i])).join(' | ');
  console.log(line(head));
  console.log(w.map((n) => '-'.repeat(n)).join('-|-'));
  rows.forEach((r) => console.log(line(r)));

  if (fails.length) {
    console.log(`\nFAIL details (${fails.length}):`);
    for (const c of fails) {
      console.log(`\n#${c.id} ${c.kind} ${label(c.rule)}  cwd=${c.cwdPath}  tool=${c.tool}`);
      console.log(`  command:  ${c.cmd.replace(/\n/g, '\n            ')}`);
      console.log(`  expected: ${c.expected}\n  actual:   ${c.actual}`);
      if (c.note) console.log(`  note:     ${c.note}`);
      if (c.err && c.err.trim()) console.log(`  stderr:   ${c.err.trim().slice(0, 300)}`);
    }
  }
  const errs = all.filter((c) => c.err && c.err.trim() && c.ok);
  for (const c of errs) warnings.push(`case ${c.id}: hook wrote to stderr: ${c.err.trim().slice(0, 160)}`);
  if (warnings.length) { console.log('\nWarnings:'); warnings.forEach((x) => console.log(`  - ${x}`)); }
  if (regexFails.length) {
    console.log(`\nFAIL regexes grep -E rejects (${regexFails.length}); the hook stops every call that file governs:`);
    regexFails.forEach((x) => console.log(`  - ${x.f} line ${x.line}, ${x.field}: ${x.re.slice(0, 120)}`));
  }
  if (uncovered.length) {
    console.log(`\nFAIL rules with no key in cases.js, so no cases (${uncovered.length}):`);
    uncovered.forEach((r) => console.log(`  - R${r.n} (line ${r.line}): ${r.reason.slice(0, 70)}`));
  }
  console.log(`\nResult: ${all.length - fails.length} OK, ${fails.length} FAIL${regexFails.length ? `, ${regexFails.length} invalid regex(es)` : ''}${uncovered.length ? `, ${uncovered.length} rule(s) without cases` : ''}`);

  if (args.md) {
    const esc = (s) => s.replace(/\|/g, '\\|');
    const md = ['| # | rule | case | expected | actual | result |', '|---|---|---|---|---|---|',
      ...rows.map((r) => `| ${r[0]} | ${esc(r[1])} | \`${esc(r[2]).replace(/`/g, "'")}\` | ${r[3]} | ${r[4]} | ${r[5] === 'OK' ? 'OK' : '**FAIL**'} |`)];
    fs.writeFileSync(args.md, `${md.join('\n')}\n`);
  }
  process.exit(fails.length || regexFails.length || uncovered.length ? 1 : 0);
})();
