#!/usr/bin/env node
'use strict';
// Cases for the PR-only git hooks: pre-push (no agent push to a protected branch), pre-merge-commit
// and pre-commit (no agent merge or commit on a protected branch), reference-transaction (pace limit:
// GUARD_MAX_OPEN_BRANCHES branches on origin waiting for a merge block a new branch), plus the re-run
// of a repo's own marked pre-push hook and a secret-scan sanity case.
//
// The hooks folder is COPIED to a throwaway folder under the system temp dir; every git run uses a
// throwaway HOME and global config there, so the real HOME and global git config are never read or
// written. Each case builds its own bare `origin` + clone with core.hooksPath = the copy. Git runs
// with CLAUDECODE=1 for the agent's steps and without it for the user's / setup steps.
//
//   node git-guard.js                 ../core/git-hooks next to this file
//   node git-guard.js --hooks <dir>   another hooks folder (copied the same way)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const fwd = (p) => p.replace(/\\/g, '/');
const argHooks = process.argv.indexOf('--hooks');
const src = path.resolve(argHooks > 0 ? process.argv[argHooks + 1] : path.join(__dirname, '..', 'core', 'git-hooks'));
if (!fs.existsSync(src)) { console.error(`setup: hooks ${src} missing`); process.exit(2); }

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'git-guard-'));
const hooksDir = path.join(work, 'hooks');
fs.cpSync(src, hooksDir, { recursive: true });
for (const f of fs.readdirSync(hooksDir)) fs.chmodSync(path.join(hooksDir, f), 0o755);

const home = path.join(work, 'home');
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(path.join(home, '.gitconfig'), '');
const envOwner = { ...process.env, HOME: fwd(home), GIT_CONFIG_GLOBAL: fwd(path.join(home, '.gitconfig')) };
for (const k of ['CLAUDECODE', 'ALLOW_MAIN_COMMIT', 'GUARD_MAX_OPEN_BRANCHES', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete envOwner[k];
const envAgent = { ...envOwner, CLAUDECODE: '1' };

function git(dir, args, env = envOwner) {
    return spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env, timeout: 120000 });
}
function gitOk(dir, args, env = envOwner) {
    const p = git(dir, args, env);
    if (p.status !== 0) throw new Error(`git ${args.join(' ')}: exit ${p.status}: ${String(p.stderr || p.error).trim().slice(0, 300)}`);
    return p;
}
const tok = () => crypto.randomBytes(6).toString('hex');
const txt = (p) => (String(p.stderr || '') + String(p.stdout || '')).replace(/\r/g, '');
const brief = (p) => `exit ${p.status}: ${txt(p).trim().replace(/\s+/g, ' ').slice(0, 300)}`;
function put(dir, files) {
    for (const [f, body] of Object.entries(files)) {
        const p = path.join(dir, f);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, body);
    }
}
function commit(dir, msg, env = envOwner) {
    gitOk(dir, ['add', '-A'], env);
    return git(dir, ['commit', '-q', '-m', msg], env);
}
const IDENT = [['user.name', 'gg test'], ['user.email', 'gg@example.com'], ['commit.gpgsign', 'false']];

let seq = 0;
function clone(base, bare, name) {
    const dir = path.join(base, name);
    gitOk(base, ['clone', '-q', '-c', 'core.autocrlf=false', fwd(bare), fwd(dir)]);
    for (const [k, v] of [...IDENT, ['tag.gpgsign', 'false'], ['core.autocrlf', 'false'], ['core.hooksPath', fwd(hooksDir)]]) gitOk(dir, ['config', k, v]);
    return dir;
}
// bare origin with one commit on `main`, a clone `dir` (with origin/HEAD set)
function scratch(label, main = 'main') {
    const base = path.join(work, `${String(++seq).padStart(2, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`);
    const bare = path.join(base, 'origin.git');
    fs.mkdirSync(base, { recursive: true });
    gitOk(base, ['init', '-q', '--bare', '-b', main, fwd(bare)]);
    const seed = path.join(base, 'seed');
    gitOk(base, ['init', '-q', '-b', main, fwd(seed)]);
    for (const [k, v] of IDENT) gitOk(seed, ['config', k, v]);
    put(seed, { 'README.md': `start ${label}\n` });
    gitOk(seed, ['add', '-A']); gitOk(seed, ['commit', '-q', '-m', 'initial']);
    gitOk(seed, ['push', '-q', fwd(bare), main]);
    const dir = clone(base, bare, 'clone');
    return { base, bare, dir, main };
}
// user: a branch off main with one commit, pushed to origin; back on main
function ownerBranch(r, name, file = `${name.replace(/\W/g, '_')}.txt`) {
    gitOk(r.dir, ['switch', '-q', '-c', name, r.main]);
    put(r.dir, { [file]: `${name} ${tok()}\n` });
    const c = commit(r.dir, `change on ${name}`);
    if (c.status !== 0) throw new Error(`commit: ${brief(c)}`);
    gitOk(r.dir, ['push', '-q', '-u', 'origin', name]);
    gitOk(r.dir, ['switch', '-q', r.main]);
}

const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail }); }
function expectRefused(name, p, re) { check(name, p.status !== 0 && (!re || re.test(txt(p))), brief(p)); }
function expectOk(name, p) { check(name, p.status === 0, brief(p)); }
function run(name, fn) {
    try { fn(); } catch (e) { check(name, false, `threw: ${e.message}`); }
}

// --- pre-push
run('push', () => {
    const r = scratch('push');
    put(r.dir, { 'a.txt': 'user on main\n' });
    commit(r.dir, 'user commit on main');
    expectRefused('agent push main refused', git(r.dir, ['push', 'origin', 'main'], envAgent), /pre-push.*'main' refused.*pr-only-to-main/s);
    expectOk('user push main passes', git(r.dir, ['push', '-q', 'origin', 'main']));
    gitOk(r.dir, ['switch', '-q', '-c', 'feat/a'], envAgent);
    put(r.dir, { 'b.txt': 'agent work\n' });
    expectOk('agent commit on work branch passes', commit(r.dir, 'agent work', envAgent));
    expectOk('agent push work branch passes', git(r.dir, ['push', '-q', '-u', 'origin', 'feat/a'], envAgent));
    expectRefused('agent push HEAD:main refused', git(r.dir, ['push', 'origin', 'HEAD:main'], envAgent), /'main' refused/);
    expectRefused('agent push to master refused', git(r.dir, ['push', 'origin', 'HEAD:refs/heads/master'], envAgent), /'master' refused/);
    expectRefused('agent push to production refused', git(r.dir, ['push', 'origin', 'HEAD:production'], envAgent), /'production' refused/);
    expectRefused('agent push work + main together refused', git(r.dir, ['push', 'origin', 'feat/a', 'HEAD:main'], envAgent), /'main' refused/);
    expectRefused('agent delete of main on origin refused', git(r.dir, ['push', 'origin', ':main'], envAgent), /'main' refused/);
    gitOk(r.dir, ['tag', '-a', 'v1.0.0', '-m', 'v1'], envAgent);
    expectOk('agent push tag passes', git(r.dir, ['push', '-q', 'origin', 'v1.0.0'], envAgent));
});
run('push default branch', () => {
    const r = scratch('default-branch', 'develop');
    gitOk(r.dir, ['switch', '-q', '-c', 'chore/x']);
    put(r.dir, { 'c.txt': 'x\n' });
    commit(r.dir, 'x');
    expectRefused('agent push to origin/HEAD branch (develop) refused', git(r.dir, ['push', 'origin', 'HEAD:develop'], envAgent), /'develop' refused/);
    expectOk('agent push chore/x passes', git(r.dir, ['push', '-q', 'origin', 'chore/x'], envAgent));
    // git hands the hook the URL instead of a remote name
    expectRefused('agent push to a URL, default branch refused', git(r.dir, ['push', fwd(r.bare), 'HEAD:develop'], envAgent), /'develop' refused/);
    expectOk('agent push to a URL, work branch passes', git(r.dir, ['push', '-q', fwd(r.bare), 'HEAD:chore/y'], envAgent));
});

// --- pre-merge-commit / pre-commit
run('merge', () => {
    const r = scratch('merge');
    ownerBranch(r, 'feat/m');
    expectRefused('agent merge --no-ff into main refused', git(r.dir, ['merge', '--no-ff', '-m', 'Merge feat/m', 'feat/m'], envAgent), /pre-merge-commit.*'main' refused/s);
    check('main unchanged after refused merge', git(r.dir, ['rev-parse', 'main']).stdout === git(r.dir, ['rev-parse', 'origin/main']).stdout, '');
    // agent merges main into its work branch: allowed
    put(r.dir, { 'main2.txt': 'user\n' });
    commit(r.dir, 'user main 2');
    gitOk(r.dir, ['push', '-q', 'origin', 'main']);
    gitOk(r.dir, ['switch', '-q', 'feat/m'], envAgent);
    expectOk('agent merge main into work branch passes', git(r.dir, ['merge', '--no-ff', '-m', 'Merge main into feat/m', 'main'], envAgent));
    // pull --ff-only on main: allowed
    const other = clone(r.base, r.bare, 'other');
    put(other, { 'o.txt': 'user elsewhere\n' });
    commit(other, 'user elsewhere');
    gitOk(other, ['push', '-q', 'origin', 'main']);
    gitOk(r.dir, ['switch', '-q', 'main'], envAgent);
    expectOk('agent pull --ff-only on main passes', git(r.dir, ['pull', '-q', '--ff-only', 'origin', 'main'], envAgent));
    expectOk('agent merge --ff-only origin/main passes', git(r.dir, ['merge', '--ff-only', 'origin/main'], envAgent));
    put(r.dir, { 'z.txt': 'agent on main\n' });
    expectRefused('agent commit on main refused', commit(r.dir, 'agent on main', envAgent), /pre-commit.*'main' blocked/s);
    gitOk(r.dir, ['reset', '-q', '--hard']);
    gitOk(r.dir, ['clean', '-qfd']);
});
run('conflict', () => {
    const r = scratch('conflict');
    gitOk(r.dir, ['switch', '-q', '-c', 'feat/c']);
    put(r.dir, { 'README.md': 'branch side\n' });
    commit(r.dir, 'branch side');
    gitOk(r.dir, ['switch', '-q', 'main']);
    put(r.dir, { 'README.md': 'main side\n' });
    commit(r.dir, 'main side');
    gitOk(r.dir, ['push', '-q', 'origin', 'main']);
    const m = git(r.dir, ['merge', '--no-ff', 'feat/c'], envAgent);
    check('conflicted merge on main stops on the conflict', m.status !== 0, brief(m));
    put(r.dir, { 'README.md': 'resolved\n' });
    expectRefused('agent concluding a conflicted merge on main refused', commit(r.dir, 'Merge feat/c', envAgent), /pre-commit.*'main' blocked/s);
    gitOk(r.dir, ['merge', '--abort']);
    // the same conflict concluded on the work branch: allowed
    gitOk(r.dir, ['switch', '-q', 'feat/c']);
    const m2 = git(r.dir, ['merge', '--no-ff', 'main'], envAgent);
    check('conflicted merge on work branch stops on the conflict', m2.status !== 0, brief(m2));
    put(r.dir, { 'README.md': 'resolved\n' });
    expectOk('agent concluding a conflicted merge on work branch passes', commit(r.dir, 'Merge main into feat/c', envAgent));
});

// --- pace limit (reference-transaction)
run('pace', () => {
    const r = scratch('pace');
    ownerBranch(r, 'feat/1');
    expectRefused('limit 1, 1 waiting: agent new branch refused', git(r.dir, ['branch', 'feat/new-one'], { ...envAgent, GUARD_MAX_OPEN_BRANCHES: '1' }), /pace limit.*1 branches.*feat\/1.*not created/s);
    ownerBranch(r, 'feat/2');
    expectOk('2 waiting: agent new branch passes', git(r.dir, ['branch', 'feat/new-a'], envAgent));
    ownerBranch(r, 'feat/3');
    const p = git(r.dir, ['switch', '-c', 'feat/new-b'], envAgent);
    expectRefused('3 waiting: agent switch -c refused', p, /pace limit.*3 branches.*feat\/1.*feat\/2.*feat\/3.*not created/s);
    expectRefused('3 waiting: agent branch <name> refused', git(r.dir, ['branch', 'feat/new-c'], envAgent), /pace limit/);
    expectRefused('3 waiting: agent checkout -b refused', git(r.dir, ['checkout', '-b', 'feat/new-d'], envAgent), /pace limit/);
    expectRefused('3 waiting: agent worktree add -b refused', git(r.dir, ['worktree', 'add', '-b', 'feat/new-e', fwd(path.join(r.base, 'wt'))], envAgent), /pace limit/);
    expectOk('3 waiting, limit 0 (off): agent new branch passes', git(r.dir, ['branch', 'feat/new-zero'], { ...envAgent, GUARD_MAX_OPEN_BRANCHES: '0' }));
    expectOk('3 waiting, limit 4: agent new branch passes', git(r.dir, ['branch', 'feat/new-four'], { ...envAgent, GUARD_MAX_OPEN_BRANCHES: '4' }));
    expectOk('3 waiting: user new branch passes', git(r.dir, ['branch', 'feat/owner']));
    // git sends an all-zero old value here too, although the branch exists
    expectOk('3 waiting: agent branch -f on an existing branch passes', git(r.dir, ['branch', '-f', 'feat/owner', 'feat/1'], envAgent));
    expectOk('3 waiting: agent switch to existing branch passes', git(r.dir, ['switch', '-q', 'feat/1'], envAgent));
    gitOk(r.dir, ['switch', '-q', 'main'], envAgent);
    // the user merges feat/1 on the hosting site (merge commit, from another clone)
    const gh = clone(r.base, r.bare, 'github');
    gitOk(gh, ['merge', '--no-ff', '-q', '-m', 'Merge pull request #1 from feat/1', 'origin/feat/1']);
    gitOk(gh, ['push', '-q', 'origin', 'main']);
    expectRefused('merged on origin but not fetched: still refused', git(r.dir, ['branch', 'feat/new-f'], envAgent), /pace limit/);
    gitOk(r.dir, ['fetch', '-q', '--prune', 'origin'], envAgent);
    expectOk('after fetch (feat/1 merged): agent new branch passes', git(r.dir, ['branch', 'feat/new-g'], envAgent));
    // a 3rd waiting again, then the user deletes one on origin (closed PR / auto-delete)
    ownerBranch(r, 'feat/4');
    expectRefused('3 waiting again: refused', git(r.dir, ['branch', 'feat/new-h'], envAgent), /pace limit/);
    gitOk(gh, ['push', '-q', 'origin', '--delete', 'feat/2']);
    gitOk(r.dir, ['fetch', '-q', '--prune', 'origin'], envAgent);
    expectOk('after a deleted branch and fetch --prune: passes', git(r.dir, ['branch', 'feat/new-i'], envAgent));
    expectOk('agent switch to main (protected, tracking) passes', git(r.dir, ['switch', '-q', 'main'], envAgent));
});
run('pace no remote', () => {
    const base = path.join(work, `${String(++seq).padStart(2, '0')}-no-remote`);
    gitOk(work, ['init', '-q', '-b', 'main', fwd(base)]);
    gitOk(base, ['config', 'core.hooksPath', fwd(hooksDir)]);
    for (const [k, v] of IDENT) gitOk(base, ['config', k, v]);
    put(base, { 'x.txt': 'x\n' });
    commit(base, 'x');
    expectOk('no remote: agent new branch passes', git(base, ['switch', '-q', '-c', 'feat/x'], envAgent));
});

// --- the repo's own pre-push hook with the marker still runs
run('own pre-push hook', () => {
    const r = scratch('own-hook');
    const own = path.join(r.dir, '.git', 'hooks', 'pre-push');
    fs.writeFileSync(own, '#!/bin/sh\n# git-guard:run-own-hook\nread -r line\necho "own hook saw: $line" >&2\nexit 7\n');
    fs.chmodSync(own, 0o755);
    gitOk(r.dir, ['switch', '-q', '-c', 'feat/o']);
    put(r.dir, { 'o.txt': 'o\n' });
    commit(r.dir, 'o');
    const p = git(r.dir, ['push', 'origin', 'feat/o'], envAgent);
    expectRefused('repo hook with marker runs and its exit counts', p, /own hook saw: refs\/heads\/feat\/o/);
});

// --- secret scan still active (pre-commit body)
run('secret scan', () => {
    const r = scratch('secret');
    gitOk(r.dir, ['switch', '-q', '-c', 'feat/s']);
    // Split so the fake key in this source does not trip the scan it tests.
    put(r.dir, { 'cfg.txt': 'key = AKIA' + 'ABCDEFGHIJKLMNOP\n' });
    expectRefused('secret in a commit refused', commit(r.dir, 's', envAgent), /secret|leak/i);
});

// --- report
let ok = 0, fail = 0;
for (const r of results) {
    if (r.ok) ok++; else fail++;
    console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}${r.ok ? '' : `  -- ${r.detail}`}`);
}
if (fail) console.log(`\nwork folder kept: ${fwd(work)}`);
else fs.rmSync(work, { recursive: true, force: true });
console.log(`\nhooks: ${fwd(src)}\nResult: ${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
