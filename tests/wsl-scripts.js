#!/usr/bin/env node
'use strict';
// Checks for optional/wsl/scripts. On Windows: wsl-run.sh with a fake wsl.exe first on PATH, so WSL never starts.
// On Linux (WSL included): wsl-mirror.sh between two throwaway folders; needs rsync and flock.
//
//   node tests/wsl-scripts.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const scripts = path.join(__dirname, '..', 'optional', 'wsl', 'scripts');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wsl-scripts-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
const fwd = (p) => p.replace(/\\/g, '/');
let ok = 0;
function check(name, cond, detail) { assert.ok(cond, `${name}\n${detail}`); console.log(`OK   ${name}`); ok++; }

function wslRun() {
  const bash = process.env.GUARD_BASH || ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find((p) => fs.existsSync(p));
  if (!bash) { console.error('setup: Git Bash not found; set GUARD_BASH'); process.exit(2); }
  const bin = path.join(work, 'bin');
  const ops = path.join(work, 'ops');
  const proj = path.join(work, 'proj');
  for (const d of [bin, ops, proj]) fs.mkdirSync(d);
  fs.copyFileSync(path.join(scripts, 'wsl-run.sh'), path.join(ops, 'wsl-run.sh'));
  fs.writeFileSync(path.join(bin, 'wsl.exe'), '#!/bin/sh\nprintf "[%s]" "$@"\nexit 3\n');
  const run = (...args) => {
    const p = spawnSync(bash, ['-c', 'PATH="$(cygpath -u "$1"):$PATH"; shift; exec bash "$@"', 'x', fwd(bin), fwd(path.join(ops, 'wsl-run.sh')), ...args],
      { encoding: 'utf8', env: { ...process.env, WSL_DISTRO: 'NoSuchDistro' } });
    return { code: p.status, out: p.stdout + p.stderr };
  };
  let r = run(fwd(proj), 'node', 'x.js');
  check('unlisted project refused without --direct', r.code === 2 && /--direct/.test(r.out), r.out);
  r = run('--direct', fwd(proj), 'node', fwd(path.join(proj, 'x.js')));
  check('--direct: distro, program and /mnt path passed on, exit code kept', r.code === 3 && /\[NoSuchDistro\]/.test(r.out) && /\[node\]\[\/mnt\/[a-z]\/.*\/proj\/x\.js\]/.test(r.out), r.out);
  r = run('--direct', fwd(proj), 'rm', 'x.js');
  check('a program off the list refused', r.code === 2 && /not allowed: rm/.test(r.out), r.out);
  r = run('--direct', '--out', fwd(path.join(proj, 'out.txt')), fwd(proj), 'node', 'x.js');
  check('--out holds the output and the exit code', r.code === 3 && /\[node\]\[x\.js\]exit=3/.test(fs.readFileSync(path.join(proj, 'out.txt'), 'utf8')), r.out);
}

function wslMirror() {
  const src = path.join(work, 'src');
  const root = path.join(work, 'mirror');
  const manifest = path.join(src, 'composer.json');
  const put = (text) => fs.writeFileSync(manifest, text);
  const read = () => fs.readFileSync(manifest, 'utf8');
  fs.mkdirSync(src);
  put('v1\n');
  const run = (script) => {
    const p = spawnSync('bash', [path.join(scripts, 'wsl-mirror.sh'), src, root, '-', 'sh', '-c', script], { encoding: 'utf8' });
    return { code: p.status, out: p.stdout + p.stderr };
  };
  // the guard "no vendor/ yet" stops before the program runs
  fs.mkdirSync(path.join(root, src, 'vendor'), { recursive: true });
  let r = run('exit 4');
  check('nothing changed: exit code kept, nothing copied back', r.code === 4 && !/copied back/.test(r.out), r.out);
  r = run('echo run > composer.json; echo new > package-lock.json');
  check('a manifest the run changed or created comes back', read() === 'run\n' && fs.existsSync(path.join(src, 'package-lock.json')), r.out);
  put('v2\n');
  r = run(`echo user > '${manifest}'`);
  check('a manifest edited in the project during the run is kept', read() === 'user\n' && !/copied back/.test(r.out), r.out);
  put('v3\n');
  r = run(`echo user > '${manifest}'; echo run > composer.json`);
  check('edited on both sides: the project\'s file is kept, conflict named', read() === 'user\n' && /CONFLICT: composer\.json/.test(r.out), r.out);
}

if (process.platform === 'win32') wslRun();
else if (['rsync', 'flock'].some((c) => spawnSync(c, ['--version']).error)) console.log('SKIP wsl-mirror.sh: needs rsync and flock');
else wslMirror();
console.log(`Result: ${ok} OK, 0 FAIL`);
