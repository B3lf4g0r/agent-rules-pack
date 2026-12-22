#!/usr/bin/env node
'use strict';
// Cases for core/ops/git-identity.sh and its callers: pre-commit, pre-push, after-merge.sh and the gh check of
// memory-guard.sh. A fake `gh` (and a fake `ssh` for a Host alias) first on PATH plays two accounts, acct-a (the
// active one) and acct-b, and logs the token each call ran with. Repos, HOME and the global git config are
// throwaway, under the system temp dir: no real account, config or network is used.
//
//   node tests/git-identity.js
// Bash: $GUARD_BASH, else Git Bash on Windows (plain "bash" there may be WSL's), else bash on PATH.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const fwd = (p) => p.replace(/\\/g, '/');
const core = path.join(__dirname, '..', 'core');
const bash = process.env.GUARD_BASH
  || (process.platform === 'win32'
    ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find((p) => fs.existsSync(p))
    : 'bash');
if (!bash) { console.error('setup: Git Bash not found; set GUARD_BASH'); process.exit(2); }

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-identity-')));
const home = path.join(work, 'home');
// laid out as installed: git-hooks/, ops/ and hooks/ side by side in ~/.claude
const claude = path.join(home, '.claude');
for (const d of ['git-hooks', 'ops', 'hooks']) fs.cpSync(path.join(core, d), path.join(claude, d), { recursive: true });
for (const f of fs.readdirSync(path.join(claude, 'git-hooks'))) fs.chmodSync(path.join(claude, 'git-hooks', f), 0o755);
const script = fwd(path.join(claude, 'ops', 'git-identity.sh'));

const bin = path.join(work, 'bin');
fs.mkdirSync(bin);
const log = path.join(work, 'gh.log');
fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh
echo "token=\${GH_TOKEN:-active} $*" >>"$FAKE_LOG"
case "$1 $2" in
  "auth token")
    u=acct-a; while [ $# -gt 0 ]; do [ "$1" = --user ] && u="$2"; shift; done
    case "$u" in acct-a) echo TOKEN-A ;; acct-b) echo TOKEN-B ;; acct-empty) ;; *) echo "no oauth token found" >&2; exit 1 ;; esac
    exit 0 ;;
  "auth git-credential") [ "$3" = get ] || exit 0; cat >/dev/null; printf 'username=acct-a\\npassword=TOKEN-A\\n'; exit 0 ;;
  "auth status") exit 0 ;;
  "pr view") printf 'OPEN\\tmain\\tfeat/x\\tabc\\t\\n'; exit 0 ;;
esac
case "$*" in
  *"repos/owner-a/app"*) [ "$GH_TOKEN" = TOKEN-A ] && echo true || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; } ;;
  *"repos/owner-b/app"*) [ "$GH_TOKEN" = TOKEN-B ] && echo true || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; } ;;
  *"repos/public/app"*) echo false ;;
  *) echo "ran: $*"; exit 7 ;;
esac
`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, 'ssh'), `#!/bin/sh
[ "$1" = -G ] || exit 255
case "$3" in gh-work) echo "hostname github.com" ;; *) echo "hostname $3" ;; esac
`, { mode: 0o755 });

const globalCfg = path.join(home, '.gitconfig');
fs.writeFileSync(globalCfg, `[user]
	name = global name
	email = global@example.com
[commit]
	gpgsign = false
[core]
	autocrlf = false
	hooksPath = ${fwd(path.join(claude, 'git-hooks'))}
[credential]
	helper = "!gh auth git-credential"
`);
const env = {
  ...process.env, HOME: fwd(home), GIT_CONFIG_GLOBAL: fwd(globalCfg), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
  FAKE_LOG: fwd(log), PATH: `${bin}${path.delimiter}${process.env.PATH}`,
};
for (const k of ['CLAUDECODE', 'GH_TOKEN', 'GITHUB_TOKEN', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_ASKPASS', 'SSH_ASKPASS']) delete env[k];

const results = [];
const all = [];   // every output, searched for tokens at the end
const wrap = (p) => {
  const out = `${p.stdout || ''}${p.stderr || ''}${p.error || ''}`.replace(/\r/g, '');
  all.push(out);
  return { code: p.status, out };
};
const git = (dir, ...a) => wrap(spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', env, timeout: 60000 }));
const gitOk = (dir, ...a) => { const r = git(dir, ...a); if (r.code !== 0) throw new Error(`git ${a.join(' ')}: ${r.out.slice(0, 300)}`); return r; };
const sh = (args, extra = {}) => wrap(spawnSync(bash, args, { encoding: 'utf8', env: { ...env, ...extra }, cwd: work, timeout: 60000, windowsHide: true }));
const ident = (...a) => sh([script, ...a]);
// Git Bash puts its own folders, with the real ssh, before PATH: put the fakes first again
const identFakeSsh = (...a) => sh(['-c', 'd="$(cygpath -u "$1" 2>/dev/null || echo "$1")"; PATH="$d:$PATH"; shift; exec bash "$@"', '-', fwd(bin), script, ...a]);
const check = (name, ok, r) => results.push({ name, ok: !!ok, detail: r ? `exit ${r.code}: ${r.out.trim().replace(/\s+/g, ' ').slice(0, 500)}` : '' });
const cas = (name, fn) => { try { fn(); } catch (e) { check(`${name}: threw ${e.message}`, false); } };
const ghLog = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');

let seq = 0;
function repo(url, cfg = {}) {
  const dir = path.join(work, `${++seq}`, 'app');
  fs.mkdirSync(dir, { recursive: true });
  gitOk(dir, 'init', '-q', '-b', 'main');
  if (url) gitOk(dir, 'remote', 'add', 'origin', url);
  for (const [k, v] of Object.entries(cfg)) gitOk(dir, 'config', '--local', k, v);
  return fwd(dir);
}
const A = { 'user.name': 'Author A', 'user.email': 'a@example.com', 'agent.ghUser': 'acct-a' };
const B = { 'user.name': 'Author B', 'user.email': 'b@example.com', 'agent.ghUser': 'acct-b' };
const urlA = 'https://github.com/owner-a/app.git';
const urlB = 'https://github.com/owner-b/app.git';
// the lines git-identity.sh prints, run as the user would paste them
function applyFix(dir, out) {
  const lines = out.split('\n').filter((l) => l.startsWith('  git config --local'));
  if (lines.length !== 2) throw new Error(`expected 2 fix lines, got ${lines.length}: ${out.slice(0, 300)}`);
  const r = sh(['-c', `cd "$1" || exit 1\n${lines.join('\n')}`, '-', dir]);
  if (r.code !== 0) throw new Error(`fix lines: ${r.out}`);
}

cas('two repos, two accounts', () => {
  const a = repo(urlA, A); const b = repo(urlB, B);
  const ra = ident('check', a);
  check('repo A (the active account): check passes with no extra setup', ra.code === 0 && /acct-a can write to owner-a\/app/.test(ra.out), ra);
  const before = ident('check', b);
  check('repo B: check stops, git would push as the active account, fix shown', before.code === 1 && /other credentials/.test(before.out) && /credential\.https:\/\/github\.com\.helper/.test(before.out), before);
  applyFix(b, before.out); applyFix(b, before.out);
  const rb = ident('check', b);
  check('repo B: check passes after the printed lines (run twice)', rb.code === 0 && /A push over HTTPS uses acct-b/.test(rb.out), rb);
  fs.rmSync(log, { force: true });
  const ga = ident('gh', a, 'pr', 'list'); const gb = ident('gh', b, 'pr', 'list');
  check('gh: each repo with its own token, exit code of gh kept', ga.code === 7 && gb.code === 7 && /token=TOKEN-A pr list/.test(ghLog()) && /token=TOKEN-B pr list/.test(ghLog()), gb);
  check('gh auth switch never called', !/auth switch/.test(ghLog()));
  const s = ident('show', b);
  check('show: values with their scope', /Author B \(local\)/.test(s.out) && /acct-b \(local\)/.test(s.out) && /https github\.com owner-b\/app \(local\)/.test(s.out) && /helper: local/.test(s.out), s);
});

cas('spaces and quotes in arguments', () => {
  fs.rmSync(log, { force: true });
  ident('gh', repo(urlA, A), 'pr', 'create', '--title', 'two words "q"');
  check('gh: arguments pass unchanged', ghLog().includes('pr create --title two words "q"'));
});

cas('agent.ghUser missing', () => {
  const r = repo(urlA);
  fs.rmSync(log, { force: true });
  const g = ident('gh', r, 'pr', 'list');
  check('not set: gh runs with the active account', g.code === 7 && /token=active pr list/.test(ghLog()), g);
  const c = ident('check', r);
  check('not set: check says so, exit 0', c.code === 0 && /not set/.test(c.out), c);
  const s = ident('show', r);
  check('not set: show gives the global author', /global name \(global\)/.test(s.out) && /agent\.ghUser: not set/.test(s.out), s);
  fs.writeFileSync(path.join(r, 'f.txt'), 'x\n'); gitOk(r, 'add', '-A');
  const m = git(r, 'commit', '-q', '-m', 'x');
  check('not set: commit with the global author passes', m.code === 0, m);
});

cas('account missing from gh', () => {
  const r = repo(urlA, { ...A, 'agent.ghUser': 'acct-none' });
  fs.rmSync(log, { force: true });
  const g = ident('gh', r, 'pr', 'list');
  check('unknown account: gh stops, nothing runs as another account', g.code === 1 && /no account 'acct-none'/.test(g.out) && !/pr list/.test(ghLog()), g);
  const c = ident('check', r);
  check('unknown account: check stops', c.code === 1 && /no account 'acct-none'/.test(c.out), c);
  const e = ident('gh', repo(urlA, { ...A, 'agent.ghUser': 'acct-empty' }), 'pr', 'list');
  check('empty token: stops', e.code === 1 && !/pr list/.test(ghLog()), e);
  const u = ident('gh', repo(urlA, { ...A, 'agent.ghUser': '' }), 'pr', 'list');
  check('empty agent.ghUser: stops', u.code === 1 && /set but empty/.test(u.out) && !/pr list/.test(ghLog()), u);
});

cas('account without access', () => {
  const c = ident('check', repo(urlB, A));
  check('no access: check stops with the reason', c.code === 1 && /acct-a cannot open owner-b\/app.*404/.test(c.out), c);
  const p = ident('check', repo('https://github.com/public/app', A));
  check('read only: check stops', p.code === 1 && /not write to it/.test(p.out), p);
});

cas('user in the remote URL', () => {
  const c = ident('check', repo('https://acct-b@github.com/owner-a/app.git', A));
  check('URL names another user: check stops', c.code === 1 && /names the user 'acct-b'/.test(c.out), c);
  const s = ident('show', repo('https://acct-b:URLSECRET@github.com/owner-a/app.git', A));
  check('show: a password in the URL is not printed', /user in the URL: acct-b/.test(s.out) && !/URLSECRET/.test(s.out), s);
});

cas('worktree', () => {
  const r = repo(urlB, B);
  fs.writeFileSync(path.join(r, 'f.txt'), 'x\n'); gitOk(r, 'add', '-A'); gitOk(r, 'commit', '-q', '-m', 'x');
  const wt = fwd(path.join(path.dirname(r), 'wt'));
  gitOk(r, 'worktree', 'add', '-q', '-b', 'wt', wt);
  applyFix(wt, ident('check', wt).out);
  const c = ident('check', wt);
  check('worktree: check passes with the repo\'s account', c.code === 0 && /acct-b can write/.test(c.out), c);
  fs.writeFileSync(path.join(wt, 'g.txt'), 'x\n'); gitOk(wt, 'add', '-A');
  const m = git(wt, 'commit', '-q', '-m', 'y');
  check('worktree: commit carries the local author', m.code === 0 && gitOk(wt, 'log', '-1', '--format=%ae').out.trim() === 'b@example.com', m);
  gitOk(r, 'config', '--local', '--unset', 'user.email');
  fs.writeFileSync(path.join(wt, 'h.txt'), 'x\n'); gitOk(wt, 'add', '-A');
  const n = git(wt, 'commit', '-q', '-m', 'z');
  check('worktree: commit without a local user.email refused', n.code !== 0 && /user\.email is not/.test(n.out), n);
});

cas('SSH remote', () => {
  const c = ident('check', repo('git@github.com:owner-a/app.git', A));
  check('SSH: access checked, the key reported and not guessed', c.code === 0 && /can write to owner-a\/app/.test(c.out) && /comes from the SSH key.*not checked/.test(c.out), c);
  const n = ident('check', repo('ssh://git@github.com:22/owner-b/app.git', A));
  check('SSH: account without access stops', n.code === 1 && /cannot open owner-b\/app/.test(n.out), n);
  const al = identFakeSsh('check', repo('gh-work:owner-b/app.git', B));
  check('SSH alias: resolved to github.com', al.code === 0 && /can write to owner-b\/app/.test(al.out), al);
  const o = identFakeSsh('check', repo('git@gitlab.example.com:owner/app.git', A));
  check('another host: access not checked, said so', o.code === 0 && /not on github\.com/.test(o.out), o);
});

cas('gh auth refused', () => {
  const r = ident('gh', repo(urlA, A), 'auth', 'token');
  check('gh auth through the script: refused', r.code === 1 && /not run through this script/.test(r.out), r);
});

cas('pre-commit', () => {
  const r = repo(urlA, { 'agent.ghUser': 'acct-a' });
  fs.writeFileSync(path.join(r, 'f.txt'), 'x\n'); gitOk(r, 'add', '-A');
  const m = git(r, 'commit', '-q', '-m', 'x');
  check('commit without a local user.email refused, fix shown', m.code !== 0 && /git config --local user\.email/.test(m.out), m);
  gitOk(r, 'config', '--local', 'user.email', 'a@example.com');
  const n = git(r, 'commit', '-q', '-m', 'x');
  check('commit passes once user.email is local', n.code === 0, n);
});

// The hook as git runs it: in the repo, with the remote's name and URL as arguments and the refs on stdin.
function prePush(dir, url) {
  const hook = fwd(path.join(claude, 'git-hooks', 'pre-push'));
  const sha = '1'.repeat(40);
  return wrap(spawnSync(bash, [hook, 'origin', url], { cwd: dir, env, encoding: 'utf8', input: `refs/heads/feat/x ${sha} refs/heads/feat/x ${sha}\n`, timeout: 60000, windowsHide: true }));
}
cas('pre-push', () => {
  const b = repo(urlB, B);
  const no = prePush(b, urlB);
  check('push over HTTPS as another account refused, fix shown', no.code === 1 && /other credentials/.test(no.out) && /push stopped/.test(no.out), no);
  applyFix(b, no.out);
  fs.rmSync(log, { force: true });
  const yes = prePush(b, urlB);
  check('push over HTTPS as agent.ghUser passes, silent, no GitHub call', yes.code === 0 && yes.out === '' && !/ api /.test(ghLog()), yes);
  const tok = prePush(b, 'https://acct-b:OTHERTOKEN@github.com/owner-b/app.git');
  check('push with another token in the URL refused', tok.code === 1, tok);
  const ssh = prePush(b, 'git@github.com:owner-b/app.git');
  check('push over SSH passes with a note', ssh.code === 0 && /SSH key/.test(ssh.out), ssh);
  const none = prePush(repo(urlA), urlA);
  check('agent.ghUser not set: push not checked', none.code === 0 && none.out === '', none);
  gitOk(b, 'config', '--local', 'agent.ghUser', 'acct-none');
  const gone = prePush(b, urlB);
  check('push with an account gh does not have refused', gone.code === 1 && /no account 'acct-none'/.test(gone.out), gone);
  // a real git push, to a folder: the hook runs, and has nothing to say about GitHub accounts
  const bare = fwd(path.join(work, 'bare.git'));
  gitOk(work, 'init', '-q', '--bare', '-b', 'main', bare);
  const l = repo(bare, A);
  fs.writeFileSync(path.join(l, 'f.txt'), 'x\n'); gitOk(l, 'add', '-A'); gitOk(l, 'commit', '-q', '-m', 'x');
  const p = git(l, 'push', 'origin', 'HEAD:feat/x');
  check('real push to a folder passes', p.code === 0 && /not checked/.test(p.out), p);
});

cas('after-merge.sh', () => {
  const am = fwd(path.join(claude, 'ops', 'after-merge.sh'));
  const bad = repo(urlB, A);
  const r = sh([am, bad, '1']);
  check('after-merge: account without access stops first', r.code === 1 && /cannot open owner-b\/app/.test(r.out) && /STOP: this repo's GitHub account/.test(r.out), r);
  const b = repo(urlB, B);
  applyFix(b, ident('check', b).out);
  fs.rmSync(log, { force: true });
  const ok = sh([am, b, '1']);
  check('after-merge: reads the PR with the repo\'s token', /PR #1 is OPEN/.test(ok.out) && /token=TOKEN-B pr view 1/.test(ghLog()), ok);
});

cas('memory-guard: gh typed directly', () => {
  const hook = fwd(path.join(claude, 'hooks', 'memory-guard.sh'));
  const guard = (cwd, command, tool = 'Bash') => wrap(spawnSync(bash, [hook], {
    cwd, encoding: 'utf8', env, timeout: 60000, windowsHide: true,
    input: JSON.stringify({ cwd: path.normalize(cwd), hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command, description: 'gh pr list' } }),
  }));
  const set = repo(urlA, A); const unset = repo(urlA);
  const denied = (r) => /"deny"/.test(r.out) && /git-identity\.sh gh <repo>/.test(r.out);
  for (const c of ['gh pr create --title x', 'git status && gh api repos/o/r', 'GH_TOKEN=x gh -R o/r pr list', 'X="$(gh pr view 1)"', 'gh pr close 4']) {
    const r = guard(set, c); check(`guard: denied in a repo with an account: ${c}`, denied(r), r);
  }
  const ps = guard(set, 'gh pr list', 'PowerShell'); check('guard: denied in PowerShell', denied(ps), ps);
  const mg = guard(set, 'gh pr merge 3'); check('guard: the merge rule speaks first', /Merging a PR/.test(mg.out), mg);
  for (const c of [`bash ${script} gh ${set} pr list`, `bash ${fwd(path.join(claude, 'ops', 'after-merge.sh'))} ${set} 3`, 'gh auth status', 'grep -rn "gh pr" docs', 'git log --oneline']) {
    const r = guard(set, c); check(`guard: passes: ${c.replace(/\S*[\\/]\.claude/g, '~/.claude').replace(set, '<repo>')}`, r.code === 0 && r.out === '', r);
  }
  const un = guard(unset, 'gh pr create --title x'); check('guard: passes in a repo without an account', un.out === '', un);
});

// A real `git push` over HTTP: a local server asks for credentials and answers the ref list, so git runs the whole
// chain (credential helper, then pre-push). url.insteadOf cannot be used to fake github.com, since the hook would see
// the rewritten URL; so this shows only that the credential git sends is the one of the repo's helper.
const httpCase = () => new Promise((resolve) => {
  const seen = [];
  const srv = http.createServer((q, s) => {
    const a = q.headers.authorization;
    if (a) seen.push(Buffer.from(a.replace('Basic ', ''), 'base64').toString());
    s.writeHead(a ? 403 : 401, { 'WWW-Authenticate': 'Basic realm="x"' }); s.end();
  });
  srv.listen(0, '127.0.0.1', () => {
    const { port } = srv.address();
    const b = repo(`http://127.0.0.1:${port}/o/r.git`, B);
    const out = ident('check', repo(urlB, B)).out;
    applyFix(b, out.split('https://github.com').join(`http://127.0.0.1:${port}`));
    fs.writeFileSync(path.join(b, 'f.txt'), 'x\n'); gitOk(b, 'add', '-A'); gitOk(b, 'commit', '-q', '-m', 'x');
    const p = require('child_process').spawn('git', ['-C', b, 'push', 'origin', 'HEAD:feat/x'], { env, stdio: 'ignore' });
    p.on('close', () => { srv.close(); check('real push over HTTP sends the account of agent.ghUser', seen.length > 0 && seen.every((x) => x === 'acct-b:TOKEN-B'), { code: 0, out: seen.join(' ') }); resolve(); });
  });
});

httpCase().catch((e) => check(`real push over HTTP: threw ${e.message}`, false)).then(() => {
  check('no token in any output', !all.some((o) => /TOKEN-[AB]|URLSECRET|OTHERTOKEN/.test(o)), { code: 0, out: all.filter((o) => /TOKEN-[AB]|URLSECRET|OTHERTOKEN/.test(o)).join(' | ') });
  let bad = 0;
  for (const x of results) {
    if (!x.ok) bad++;
    console.log(`${x.ok ? 'ok  ' : 'FAIL'} ${x.name}${x.ok ? '' : `\n     ${x.detail}`}`);
  }
  console.log(`${results.length - bad}/${results.length} passed`);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* temp folder; Windows may hold a file */ }
  process.exit(bad ? 1 : 0);
});
