#!/usr/bin/env node
'use strict';
// Cases for core/ops/after-merge.sh. Each case builds a bare `origin`, the user's clone `work` and a
// `github` clone that plays the merge button (merge commit or squash). A fake `gh` first on PATH
// answers from files in the case's folder (view-<n>, head-<branch>, base-<branch>, runs, noauth).
// Everything lives in a throwaway folder under the system temp dir, with a throwaway HOME and global
// git config, so the real ones are never read or written.
//
//   node tests/after-merge.js
// Bash: $GUARD_BASH, else Git Bash on Windows (plain "bash" there may be WSL's), else bash on PATH.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const fwd = (p) => p.replace(/\\/g, '/');
const script = fwd(path.join(__dirname, '..', 'core', 'ops', 'after-merge.sh'));
const bash = process.env.GUARD_BASH
  || (process.platform === 'win32'
    ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find((p) => fs.existsSync(p))
    : 'bash');
if (!bash) { console.error('setup: Git Bash not found; set GUARD_BASH'); process.exit(2); }

// the long name: a short Windows one (RUNNER~1) never equals the folder /proc shows for a running process
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'after-merge-')));
const home = path.join(work, 'home');
fs.mkdirSync(home);
fs.writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = am test\n\temail = am@example.com\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n');
const baseEnv = { ...process.env, HOME: fwd(home), GIT_CONFIG_GLOBAL: fwd(path.join(home, '.gitconfig')) };
for (const k of ['CLAUDECODE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete baseEnv[k];

const FAKE_GH = `#!/bin/sh
d="$FAKE_GH"
[ -f "$d/noauth" ] && { echo "You are not logged into any GitHub hosts." >&2; exit 4; }
case "$1 $2" in
  "auth status") exit 0 ;;
  "pr view") [ -f "$d/view-$3" ] || { echo "no pull requests found for $3" >&2; exit 1; }; cat "$d/view-$3"; exit 0 ;;
  "pr list") shift 2; k=""
    while [ $# -gt 0 ]; do case "$1" in --head) k="head-$2" ;; --base) k="base-$2" ;; esac; shift; done
    k="$(printf %s "$k" | tr / _)"
    case "$k" in base-*) [ -f "$d/listfail" ] && { echo "HTTP 502" >&2; exit 1; } ;; esac
    [ -f "$d/$k" ] && cat "$d/$k"; exit 0 ;;
  "run list") [ -f "$d/runs" ] && cat "$d/runs"; exit 0 ;;
esac
echo "fake gh: unexpected: $*" >&2; exit 2
`;

function git(dir, args) {
  const p = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: baseEnv, timeout: 60000 });
  if (p.status !== 0) throw new Error(`git ${args.join(' ')}: ${String(p.stderr || p.error).trim().slice(0, 300)}`);
  return p.stdout.trim();
}
const tryGit = (dir, args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: baseEnv });

let seq = 0;
function repo(label, main = 'main') {
  const base = path.join(work, `${String(++seq).padStart(2, '0')}-${label.replace(/\W+/g, '-')}`);
  const bare = fwd(path.join(base, 'origin.git'));
  fs.mkdirSync(base, { recursive: true });
  git(base, ['init', '-q', '--bare', '-b', main, bare]);
  const seed = path.join(base, 'seed');
  git(base, ['init', '-q', '-b', main, fwd(seed)]);
  fs.writeFileSync(path.join(seed, 'README.md'), `start ${label}\n`);
  git(seed, ['add', '-A']); git(seed, ['commit', '-q', '-m', 'initial']); git(seed, ['push', '-q', bare, main]);
  const dir = fwd(path.join(base, 'work'));
  const gh = fwd(path.join(base, 'github'));
  git(base, ['clone', '-q', bare, dir]);
  git(base, ['clone', '-q', bare, gh]);
  const fake = path.join(base, 'fake');
  fs.mkdirSync(fake);
  fs.writeFileSync(path.join(fake, 'gh'), FAKE_GH, { mode: 0o755 });
  return { base, bare, dir, gh, fake, main };
}
// the user's work branch with one commit (or more), pushed; the clone stays on it
function feature(r, name, commits = 1) {
  git(r.dir, ['switch', '-q', '-c', name, r.main]);
  for (let i = 0; i < commits; i++) {
    fs.writeFileSync(path.join(r.dir, `${name.replace(/\W/g, '_')}-${i}.txt`), `${name} ${i}\n`);
    git(r.dir, ['add', '-A']); git(r.dir, ['commit', '-q', '-m', `${name} change ${i}`]);
  }
  git(r.dir, ['push', '-q', '-u', 'origin', name]);
  return git(r.dir, ['rev-parse', 'HEAD']);
}
// the merge button on GitHub: merge commit or squash into base; the PR's data for the fake gh
function mergeOnGithub(r, n, name, kind = 'merge', base = r.main, { deleteBranch = true } = {}) {
  git(r.gh, ['fetch', '-q', 'origin']);
  git(r.gh, ['switch', '-q', '-C', base, `origin/${base}`]);
  const oid = git(r.gh, ['rev-parse', `origin/${name}`]);
  if (kind === 'squash') {
    git(r.gh, ['merge', '-q', '--squash', `origin/${name}`]);
    git(r.gh, ['commit', '-q', '-m', `${name} (#${n})`]);
  } else git(r.gh, ['merge', '-q', '--no-ff', '-m', `Merge pull request #${n} from ${name}`, `origin/${name}`]);
  git(r.gh, ['push', '-q', 'origin', base]);
  if (deleteBranch) git(r.gh, ['push', '-q', 'origin', '--delete', name]);
  const mc = git(r.gh, ['rev-parse', 'HEAD']);
  pr(r, n, 'MERGED', base, name, oid, mc);
  return { oid, mc };
}
function pr(r, n, state, base, head, oid, mc = '') {
  fs.writeFileSync(path.join(r.fake, `view-${n}`), `${state}\t${base}\t${head}\t${oid}\t${mc}\n`);
  if (state === 'MERGED') fs.appendFileSync(path.join(r.fake, `head-${head.replace(/\//g, '_')}`), `#${n} PR ${n}\n`);
}
function run(r, ...args) {
  const env = { ...baseEnv, FAKE_GH: fwd(r.fake), PATH: `${r.fake}${path.delimiter}${process.env.PATH}` };
  const p = spawnSync(bash, [script, r.dir, ...args], { encoding: 'utf8', env, timeout: 120000, windowsHide: true });
  const out = `${p.stdout || ''}${p.stderr || ''}`.replace(/\r/g, '');
  return { code: p.status, out, last: out.trim().split('\n').pop() };
}
const head = (r) => git(r.dir, ['rev-parse', 'HEAD']);
const branch = (r) => git(r.dir, ['symbolic-ref', '--short', 'HEAD']);
const exists = (r, b) => tryGit(r.dir, ['rev-parse', '-q', '--verify', `refs/heads/${b}`]).status === 0;

const results = [];
function check(name, ok, res) { results.push({ name, ok: !!ok, detail: res ? `exit ${res.code}: ${res.out.trim().replace(/\s+/g, ' ').slice(0, 400)}` : '' }); }
function cas(name, fn) { try { fn(); } catch (e) { check(`${name}: threw ${e.message}`, false); } }

cas('merge commit', () => {
  const r = repo('merge');
  feature(r, 'feat/a');
  const { mc } = mergeOnGithub(r, 12, 'feat/a');
  const res = run(r, '12');
  check('merge: RESULT OK, exit 0', res.code === 0 && res.last === 'RESULT: OK', res);
  check('merge: on main, merge commit in', branch(r) === 'main' && tryGit(r.dir, ['merge-base', '--is-ancestor', mc, 'HEAD']).status === 0, res);
  check('merge: local branch deleted', !exists(r, 'feat/a') && /Branch feat\/a: deleted/.test(res.out), res);
  const again = run(r, '12');
  check('rerun: OK and says already up to date', again.code === 0 && /already gone locally/.test(again.out) && /Already up to date/.test(again.out), again);
  const bare = run(r);
  check('rerun without number on main: OK, up to date', bare.code === 0 && /nothing to clean/.test(bare.out) && /Already up to date/.test(bare.out), bare);
});

cas('no number', () => {
  const r = repo('no-number');
  feature(r, 'feat/b');
  mergeOnGithub(r, 3, 'feat/b');
  const res = run(r);
  check('no number: takes the PR of the current branch', res.code === 0 && /PR #3: feat\/b -> main/.test(res.out) && !exists(r, 'feat/b'), res);
});

cas('squash', () => {
  const r = repo('squash');
  const tip = feature(r, 'feat/s', 2);
  mergeOnGithub(r, 7, 'feat/s', 'squash', 'main', { deleteBranch: false });
  const res = run(r, '7');
  check('squash: OK, FORCE_DELETE with the tip, branch still there', res.code === 0 && res.out.includes(`FORCE_DELETE: feat/s ${tip}`) && exists(r, 'feat/s'), res);
  check('squash: origin branch reported for the pace limit', /origin\/feat\/s is still on GitHub/.test(res.out), res);
  check('squash: no force delete text in the script', !/branch +(-D|--delete +--force)/.test(fs.readFileSync(script, 'utf8')), null);
});

cas('not merged', () => {
  const r = repo('open');
  const tip = feature(r, 'feat/o');
  pr(r, 5, 'OPEN', 'main', 'feat/o', tip);
  const res = run(r, '5');
  check('open PR: STOP, exit 1, nothing changed', res.code === 1 && /^STOP: PR #5 is OPEN/.test(res.last) && branch(r) === 'feat/o' && head(r) === tip && exists(r, 'feat/o'), res);
});

cas('uncommitted', () => {
  const r = repo('dirty');
  feature(r, 'feat/d');
  mergeOnGithub(r, 8, 'feat/d');
  fs.appendFileSync(path.join(r.dir, 'README.md'), 'edit\n');
  const before = head(r);
  const res = run(r, '8');
  check('uncommitted: STOP, branch and file kept', res.code === 1 && /^STOP: commit or set aside/.test(res.last) && branch(r) === 'feat/d' && head(r) === before && /edit/.test(fs.readFileSync(path.join(r.dir, 'README.md'), 'utf8')), res);
});

cas('extra commits', () => {
  const r = repo('extra');
  feature(r, 'feat/e');
  mergeOnGithub(r, 9, 'feat/e');
  git(r.dir, ['switch', '-q', 'feat/e']);
  fs.writeFileSync(path.join(r.dir, 'later.txt'), 'later\n');
  git(r.dir, ['add', '-A']); git(r.dir, ['commit', '-q', '-m', 'work after the PR']);
  const res = run(r, '9');
  check('extra commits: OK, branch kept, commit listed', res.code === 0 && exists(r, 'feat/e') && /kept, it has commits that are not in the PR/.test(res.out) && /work after the PR/.test(res.out) && branch(r) === 'main', res);
});

cas('two PRs', () => {
  const r = repo('two');
  feature(r, 'feat/x');
  feature(r, 'feat/y');
  mergeOnGithub(r, 21, 'feat/x');
  mergeOnGithub(r, 22, 'feat/y', 'squash');
  const res = run(r, '21', '22');
  check('two PRs: first deleted, squash one marked, on main', res.code === 0 && !exists(r, 'feat/x') && /FORCE_DELETE: feat\/y /.test(res.out) && branch(r) === 'main', res);
});

cas('different bases', () => {
  const r = repo('bases');
  git(r.dir, ['push', '-q', 'origin', 'main:production']);
  feature(r, 'feat/p');
  feature(r, 'feat/q');
  mergeOnGithub(r, 31, 'feat/p');
  mergeOnGithub(r, 32, 'feat/q', 'merge', 'production');
  const res = run(r, '31', '32');
  check('different bases: STOP, nothing changed', res.code === 1 && /different branches/.test(res.last) && exists(r, 'feat/p') && branch(r) === 'feat/q', res);
});

cas('master', () => {
  const r = repo('master', 'master');
  feature(r, 'fix/m');
  mergeOnGithub(r, 4, 'fix/m');
  const res = run(r, '4');
  check('master: OK, on master, branch deleted', res.code === 0 && branch(r) === 'master' && !exists(r, 'fix/m'), res);
});

cas('dry run', () => {
  const r = repo('dry');
  const tip = feature(r, 'feat/r');
  mergeOnGithub(r, 6, 'feat/r');
  const origin = git(r.dir, ['rev-parse', 'origin/main']);
  const res = run(r, '--dry-run', '6');
  check('dry run: OK, nothing changed, not even a fetch', res.code === 0 && /Dry run: nothing was changed/.test(res.out) && branch(r) === 'feat/r' && head(r) === tip && exists(r, 'feat/r') && git(r.dir, ['rev-parse', 'origin/main']) === origin, res);
});

cas('no gh access', () => {
  const r = repo('noauth');
  feature(r, 'feat/n');
  fs.writeFileSync(path.join(r.fake, 'noauth'), '');
  const res = run(r, '1');
  check('no gh access: STOP naming gh auth status', res.code === 1 && /gh is not signed in/.test(res.last), res);
});

cas('git operation in progress', () => {
  const r = repo('lock');
  feature(r, 'feat/l');
  mergeOnGithub(r, 2, 'feat/l');
  const lock = path.join(r.dir, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  const res = run(r, '2');
  fs.unlinkSync(lock);
  check('index.lock: STOP, nothing changed', res.code === 1 && /git operation is in progress/.test(res.last) && exists(r, 'feat/l'), res);
});

cas('worktree and open PR on the branch', () => {
  const r = repo('kept');
  feature(r, 'feat/w');
  feature(r, 'feat/k');
  mergeOnGithub(r, 41, 'feat/w');
  mergeOnGithub(r, 42, 'feat/k');
  git(r.dir, ['switch', '-q', 'main']);
  git(r.dir, ['worktree', 'add', '-q', fwd(path.join(r.base, 'wt')), 'feat/w']);
  fs.writeFileSync(path.join(r.fake, 'base-feat_k'), '43\n');
  const res = run(r, '41', '42');
  check('worktree branch kept', exists(r, 'feat/w') && /Branch feat\/w: kept, a worktree uses it/.test(res.out), res);
  check('branch with an open PR on it kept', exists(r, 'feat/k') && /Branch feat\/k: kept, open PR\(s\) start from it: 43/.test(res.out) && res.code === 0, res);
});

cas('open PRs unknown', () => {
  const r = repo('listfail');
  feature(r, 'feat/u');
  mergeOnGithub(r, 51, 'feat/u');
  fs.writeFileSync(path.join(r.fake, 'listfail'), '');
  const res = run(r, '51');
  check('gh pr list failed: branch kept, reason given', res.code === 0 && exists(r, 'feat/u') && /Branch feat\/u: kept, GitHub could not say/.test(res.out), res);
});

cas('CI failure reported', () => {
  const r = repo('ci');
  feature(r, 'feat/c');
  mergeOnGithub(r, 11, 'feat/c');
  fs.writeFileSync(path.join(r.fake, 'runs'), 'tests: completed failure\n');
  const res = run(r, '11');
  check('CI failure listed', res.code === 0 && /CI on .*failed or not finished/.test(res.out) && /tests: completed failure/.test(res.out), res);
});

// a test run working in the repo (seen through /proc, which Git Bash and Linux both have)
const procCase = new Promise((resolve) => {
  let r;
  try { r = repo('busy'); feature(r, 'feat/z'); mergeOnGithub(r, 13, 'feat/z'); } catch (e) { check(`busy: threw ${e.message}`, false); return resolve(); }
  const child = spawn(bash, ['-c', 'sleep 20; : artisan test'], { cwd: r.dir, env: baseEnv, windowsHide: true, stdio: 'ignore' });
  setTimeout(() => {
    const res = run(r, '13');
    child.kill();
    check('busy run: STOP, nothing changed', res.code === 1 && /test, build or deploy run is working/.test(res.last) && exists(r, 'feat/z'), res);
    resolve();
  }, 1500);
});

// the same, for a run started from the repo's short Windows name (WORK~1): /proc shows the name it was started with
const shortCase = procCase.then(() => new Promise((resolve) => {
  if (process.platform !== 'win32') return resolve();
  let r;
  try { r = repo('busy-short'); feature(r, 'feat/v'); mergeOnGithub(r, 14, 'feat/v'); } catch (e) { check(`busy, short name: threw ${e.message}`, false); return resolve(); }
  const short = spawnSync(bash, ['-c', 'cygpath -d "$1"', '-', r.dir], { encoding: 'utf8' }).stdout.trim();
  if (!short.includes('~')) { console.log('skip busy run, short Windows name: short names are off on this drive'); return resolve(); }
  const child = spawn(bash, ['-c', 'sleep 20; : artisan test'], { cwd: short, env: baseEnv, windowsHide: true, stdio: 'ignore' });
  setTimeout(() => {
    const res = run(r, '14');
    child.kill();
    check('busy run, short Windows name: STOP, nothing changed', res.code === 1 && /test, build or deploy run is working/.test(res.last) && exists(r, 'feat/v'), res);
    resolve();
  }, 1500);
}));

shortCase.then(() => {
  let bad = 0;
  for (const x of results) {
    if (!x.ok) bad++;
    console.log(`${x.ok ? 'ok  ' : 'FAIL'} ${x.name}${x.ok ? '' : `\n     ${x.detail}`}`);
  }
  console.log(`${results.length - bad}/${results.length} passed`);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* temp folder; Windows may hold a file */ }
  process.exit(bad ? 1 : 0);
});
