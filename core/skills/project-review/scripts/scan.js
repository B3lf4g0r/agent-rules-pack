#!/usr/bin/env node
'use strict';
// Runs the scanners that are installed over a work folder made by intake.js, without the project's own config.
//
//   node scan.js <work folder>                       writes <work folder>/scan.json and prints it
//   node scan.js <work folder> --report <review.md>  checks that the report shows no secret (exit 1 when it does)
//
// Every check ends as "ran", "not run" (with the reason) or "failed": a missing tool is never "ok".
// Secret values, commit authors and code lines from the tools' output are dropped here, before anything is written.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const win = process.platform === 'win32';
const fwd = (p) => p.replace(/\\/g, '/');
const [work, flag, report] = process.argv.slice(2);
if (!work || !fs.existsSync(path.join(work, 'intake.json')) || (flag && (flag !== '--report' || !report))) {
  console.error('usage: node scan.js <work folder with intake.json> [--report <review.md>]');
  process.exit(2);
}
const info = JSON.parse(fs.readFileSync(path.join(work, 'intake.json'), 'utf8'));
const tools = path.join(work, 'tools');
fs.mkdirSync(tools, { recursive: true });

// Our own gitleaks config: a .gitleaks.toml or .gitleaksignore in the project can hide its secrets.
const config = path.join(tools, 'gitleaks.toml');
fs.writeFileSync(config, `[extend]
useDefault = true
[[rules]]
id = "laravel-app-key"
description = "Laravel APP_KEY"
regex = '''APP_KEY\\s*[=:]\\s*["']?(base64:[A-Za-z0-9+/=]{40,})'''
secretGroup = 1
`);

// shell only on Windows, where composer and npm are .bat / .cmd files; every argument is a constant of this script
function run(cmd, args, cwd, shell = false) {
  return new Promise((res) => {
    const p = shell ? spawn([cmd, ...args].join(' '), { cwd, shell: true }) : spawn(cmd, args, { cwd });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => res({ code: null, missing: e.code === 'ENOENT', out, err: e.message }));
    p.on('close', (code) => res({ code, out, err }));
  });
}
const has = async (cmd, arg, shell) => (await run(cmd, [arg], tools, shell)).code === 0;
const notRun = (reason) => ({ state: 'not run', reason });
const parse = (s) => { try { return JSON.parse(s); } catch { return undefined; } };

const gitleaksArgs = (kind, target, ...more) => [kind, '--no-banner', '--no-color', '--log-level', 'error', '-c', config, '-i', tools, '--ignore-gitleaks-allow', '-f', 'json', '-r', '-', ...more, target];

async function gitleaks(kind, target) {
  const r = await run('gitleaks', gitleaksArgs(kind, target, '--redact'), tools);
  const list = parse(r.out);
  if (r.missing) return notRun('gitleaks is not installed');
  if (![0, 1].includes(r.code) || !Array.isArray(list)) return { state: 'failed', reason: `exit ${r.code}` };
  const rel = (f) => (kind === 'dir' ? fwd(path.relative(target, f)) : f);
  return { state: 'ran', findings: list.map((f) => ({ rule: f.RuleID, file: rel(f.File), line: f.StartLine, ...(f.Commit ? { commit: f.Commit.slice(0, 12) } : {}) })) };
}

async function semgrep() {
  if (!(await has('semgrep', '--version'))) return notRun('semgrep is not installed');
  const r = await run('semgrep', ['scan', '--metrics=off', '--disable-nosem', '--config', 'p/default', '--json', '--quiet', '.'], info.src);
  const j = parse(r.out);
  if (!j || !Array.isArray(j.results)) return { state: 'failed', reason: `exit ${r.code}` };
  return { state: 'ran', findings: j.results.map((x) => ({ rule: x.check_id, severity: x.extra && x.extra.severity, file: fwd(x.path), line: x.start.line })) };
}

function find(dir, names, rel = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'vendor' ? [] : find(path.join(dir, e.name), names, r);
    return names.includes(e.name) ? [r] : [];
  });
}

// The lock file alone, in an empty folder: the project's composer.json, auth.json and .npmrc choose no server,
// ignore no advisory and load no plugin.
async function audit(tool, lock, n, asName, args, read) {
  const dir = path.join(tools, `${tool}-${n}`);
  fs.mkdirSync(dir, { recursive: true });
  if (tool === 'composer') fs.writeFileSync(path.join(dir, 'composer.json'), '{}\n');
  fs.copyFileSync(path.join(info.src, lock), path.join(dir, asName));
  const r = await run(tool, args, dir, win);
  const j = parse(r.out);
  const findings = j && read(j);
  return findings ? { state: 'ran', lock, findings } : { state: 'failed', lock, reason: `exit ${r.code}, no advisory list (offline or unreadable lock?)` };
}
const composerRead = (j) => j.advisories && Object.entries(j.advisories).flatMap(([pkg, list]) => Object.values(list).map((a) => ({ package: pkg, id: a.cve || a.advisoryId, severity: a.severity, title: a.title, affected: a.affectedVersions })));
const npmRead = (j) => j.vulnerabilities && Object.values(j.vulnerabilities).map((v) => ({ package: v.name, severity: v.severity, range: v.range, titles: v.via.filter((x) => x.title).map((x) => x.title) }));

async function audits(tool, names, asName, args, read) {
  const locks = find(info.src, names);
  if (!locks.length) return [notRun(`no ${names[0]} in the project`)];
  if (!(await has(tool, '--version', win))) return [notRun(`${tool} is not installed`)];
  return Promise.all(locks.map((l, i) => audit(tool, l, i + 1, asName, args, read)));
}

async function scan() {
  const [files, history, sem, composer, npm] = await Promise.all([
    gitleaks('dir', info.src),
    info.history ? gitleaks('git', info.history) : notRun(info.noHistoryReason || 'no git history'),
    semgrep(),
    audits('composer', ['composer.lock'], 'composer.lock', ['audit', '--locked', '--no-plugins', '--no-scripts', '--no-interaction', '--format=json'], composerRead),
    audits('npm', ['package-lock.json', 'npm-shrinkwrap.json'], 'package-lock.json', ['audit', '--package-lock-only', '--ignore-scripts', '--json', '--registry=https://registry.npmjs.org/'], npmRead),
  ]);
  const result = { 'gitleaks (files)': files, 'gitleaks (history)': history, semgrep: sem, 'composer audit': composer, 'npm audit': npm,
    'PHPStan / Larastan': notRun('can run project code; only with the user\'s yes, in an isolated container') };
  const text = JSON.stringify(result, null, 2);
  fs.writeFileSync(path.join(work, 'scan.json'), `${text}\n`);
  console.log(text);
}

// The report must hold no secret gitleaks recognises, and none of the values it finds in the project
// (a password quoted without its variable name matches no rule). The values stay in memory.
async function checkReport() {
  const text = fs.readFileSync(report, 'utf8');
  const targets = [['dir', report], ['dir', info.src], ...(info.history ? [['git', info.history]] : [])];
  const runs = await Promise.all(targets.map(([k, t]) => run('gitleaks', gitleaksArgs(k, t), tools)));
  const lists = runs.map((r) => parse(r.out));
  if (runs.some((r, i) => ![0, 1].includes(r.code) || !Array.isArray(lists[i]))) {
    console.log(`report NOT CHECKED: ${runs.some((r) => r.missing) ? 'gitleaks is not installed' : 'gitleaks failed'}`);
    process.exitCode = 3;
    return;
  }
  const lines = new Set(lists[0].map((f) => f.StartLine));
  const values = lists.slice(1).flat().map((f) => f.Secret).filter((v) => v && v.length >= 6);
  text.split('\n').forEach((l, i) => { if (values.some((v) => l.includes(v.split('\n')[0]))) lines.add(i + 1); });
  console.log(lines.size ? `report shows a secret at line ${[...lines].sort((a, b) => a - b).join(', ')}: write [hidden]` : 'report clean: no known secret in it');
  process.exitCode = lines.size ? 1 : 0;
}

(flag ? checkReport() : scan()).catch((e) => { console.error(`scan: ${e.stack}`); process.exit(2); });
