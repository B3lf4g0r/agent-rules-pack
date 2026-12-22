#!/usr/bin/env node
'use strict';
// Cases for the secret scan in the pre-commit hook.
// The hooks folder is copied to a throwaway folder under the system temp dir. Each case builds a
// throwaway repo there, stages files and runs the hook in it as git does (cwd = the work tree), then
// checks exit code and stderr. Every case runs twice: with gitleaks (when it is installed) and
// without it (PATH, HOME and LOCALAPPDATA emptied of it, so the built-in patterns run). The last
// cases run a real `git commit` through a repo-local core.hooksPath. HOME and the global git config
// point into the throwaway folder, so the real ones are never read or written.
//
//   node secret-scan.js                 ../core/git-hooks next to this file
//   node secret-scan.js --hooks <dir>   another hooks folder
// bash: $GUARD_BASH, else Git Bash on Windows, else `bash` on PATH.
// Fake keys are random on every run (gitleaks ignores low-entropy ones) and built in code, so this
// file holds no key.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const fwd = (p) => p.replace(/\\/g, '/');
const win = process.platform === 'win32';
const argHooks = process.argv.indexOf('--hooks');
const src = path.resolve(argHooks > 0 ? process.argv[argHooks + 1] : path.join(__dirname, '..', 'core', 'git-hooks'));
const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bash = process.env.GUARD_BASH || (win && fs.existsSync(gitBash) ? gitBash : 'bash');
if (!fs.existsSync(path.join(src, 'pre-commit'))) { console.error(`setup: no pre-commit in ${src}`); process.exit(2); }
if (spawnSync(bash, ['-c', 'exit 0']).status !== 0) { console.error(`setup: bash not usable: ${bash} (set GUARD_BASH)`); process.exit(2); }

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-scan-'));
const hooksDir = path.join(work, 'hooks');
fs.cpSync(src, hooksDir, { recursive: true });
for (const f of fs.readdirSync(hooksDir)) fs.chmodSync(path.join(hooksDir, f), 0o755);
const hook = fwd(path.join(hooksDir, 'pre-commit'));

// --- environments: with gitleaks, and without it anywhere the hook looks
const sep = win ? ';' : ':';
const hasGl = (dir) => ['gitleaks', 'gitleaks.exe'].some((b) => fs.existsSync(path.join(dir, b)));
const base = { ...process.env };
for (const k of ['CLAUDECODE', 'ALLOW_MAIN_COMMIT', 'GUARD_MAX_OPEN_BRANCHES', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete base[k];
const pathKey = Object.keys(base).find((k) => k.toUpperCase() === 'PATH');
const dirs = base[pathKey].split(sep).filter(Boolean);

// where the hook would find gitleaks: PATH, ~/.local/bin, a winget install
function findGitleaksDir() {
    const onPath = dirs.find(hasGl);
    if (onPath) return onPath;
    const local = path.join(os.homedir(), '.local', 'bin');
    if (hasGl(local)) return local;
    const pk = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    if (pk && fs.existsSync(pk)) {
        const d = fs.readdirSync(pk).find((n) => n.startsWith('Gitleaks.Gitleaks_') && hasGl(path.join(pk, n)));
        if (d) return path.join(pk, d);
    }
    return '';
}
const glDir = findGitleaksDir();

function isolatedEnv(name, pathDirs) {
    const home = path.join(work, name);
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, '.gitconfig'), '');
    const env = { ...base, [pathKey]: pathDirs.join(sep), HOME: fwd(home), GIT_CONFIG_GLOBAL: fwd(path.join(home, '.gitconfig')) };
    delete env.LOCALAPPDATA;
    return env;
}
const envGl = glDir ? isolatedEnv('home-gl', [glDir, ...dirs.filter((d) => !hasGl(d))]) : null;
const envNoGl = isolatedEnv('home-nogl', dirs.filter((d) => !hasGl(d)));

function git(dir, args, env = envNoGl) {
    const p = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
    if (p.status !== 0 && args[0] !== 'commit') throw new Error(`git ${args.join(' ')}: ${p.stderr}`);
    return p;
}
function repo(name, branch = 'feat/x') {
    const dir = path.join(work, name);
    fs.mkdirSync(dir, { recursive: true });
    git(dir, ['init', '-q', '-b', branch]);
    git(dir, ['config', 'user.name', 'scan test']);
    git(dir, ['config', 'user.email', 'scan@example.com']);
    git(dir, ['config', 'commit.gpgsign', 'false']);
    git(dir, ['config', 'core.autocrlf', 'false']);
    return dir;
}
function put(dir, files) {
    for (const [f, body] of Object.entries(files)) {
        const p = path.join(dir, f);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, body);
    }
    git(dir, ['add', '-A']);
}

// --- random fake keys in each provider's format
const rnd = (chars, n) => Array.from(crypto.randomBytes(n), (b) => chars[b % chars.length]).join('');
const UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const AL = `${UP}abcdefghijklmnopqrstuvwxyz0123456789`;
const b64 = (n) => crypto.randomBytes(n).toString('base64');
const pemBody = () => b64(900).match(/.{1,64}/g).join('\n');
const K = {
    rsa: `-----BEGIN ${'RSA'} PRIVATE KEY-----\n${pemBody()}\n-----END RSA PRIVATE KEY-----\n`,
    openssh: `-----BEGIN ${'OPENSSH'} PRIVATE KEY-----\n${pemBody()}\n-----END OPENSSH PRIVATE KEY-----\n`,
    aws: 'AKIA' + rnd(`${UP}234567`, 16),
    ghp: 'ghp_' + rnd(AL, 36),
    ghpat: 'github_pat_' + rnd(AL, 22) + '_' + rnd(AL, 59),
    slack: `xoxb-${rnd('0123456789', 12)}-${rnd('0123456789', 13)}-${rnd(AL, 24)}`,
    stripe: 'sk_' + 'live_' + rnd(AL, 99).slice(0, 48),
    google: 'AIza' + rnd(`${AL}_-`, 35),
    anthropic: 'sk-' + 'ant-api03-' + rnd(`${AL}_-`, 93) + 'AA',
    openai: 'sk-' + 'proj-' + rnd(AL, 58) + 'T3Blbk' + 'FJ' + rnd(AL, 58),
    appKey: 'APP_KEY=base64:' + b64(32),
};

// file / line: where the finding is; kind: built-in pattern name; expect: 'pass' | 'block'
const CASES = [
    { name: 'clean change', files: { 'a.txt': 'hello\n' }, expect: 'pass' },
    { name: 'RSA private key', files: { 'id_rsa': K.rsa }, expect: 'block', file: 'id_rsa', line: 1, kind: 'private key', secret: K.rsa.split('\n')[1] },
    { name: 'OpenSSH private key', files: { 'k/key': K.openssh }, expect: 'block', file: 'k/key', line: 1, kind: 'private key' },
    { name: 'AWS access key, line 3', files: { 'cfg.ini': `a=1\nb=2\naws_access_key_id = ${K.aws}\n` }, expect: 'block', file: 'cfg.ini', line: 3, kind: 'AWS access key', secret: K.aws },
    { name: 'GitHub ghp_ token', files: { 'x.js': `const t = '${K.ghp}';\n` }, expect: 'block', file: 'x.js', line: 1, kind: 'GitHub token', secret: K.ghp },
    { name: 'GitHub fine-grained token', files: { 'x.sh': `GH=${K.ghpat}\n` }, expect: 'block', file: 'x.sh', line: 1, kind: 'GitHub token', secret: K.ghpat },
    { name: 'Slack bot token', files: { 'n.py': `T = "${K.slack}"\n` }, expect: 'block', file: 'n.py', line: 1, kind: 'Slack token', secret: K.slack },
    { name: 'Stripe live key', files: { 'pay.php': `$k = '${K.stripe}';\n` }, expect: 'block', file: 'pay.php', line: 1, kind: 'Stripe live key', secret: K.stripe },
    { name: 'Google API key', files: { 'map.vue': `key: "${K.google}"\n` }, expect: 'block', file: 'map.vue', line: 1, kind: 'Google API key', secret: K.google },
    { name: 'Anthropic key', files: { 'ai.ts': `const k = "${K.anthropic}"\n` }, expect: 'block', file: 'ai.ts', line: 1, kind: 'Anthropic API key', secret: K.anthropic },
    { name: 'OpenAI project key', files: { 'ai.ts': `const k = "${K.openai}"\n` }, expect: 'block', file: 'ai.ts', line: 1, kind: 'OpenAI API key', secret: K.openai },
    { name: 'Laravel APP_KEY in a config file', files: { 'config/x.php': `${K.appKey}\n` }, expect: 'block', file: 'config/x.php', line: 1, kind: 'Laravel APP_KEY', builtinAlways: true, note: 'gitleaks 8.30.1 has no rule for it' },
    { name: '.env committed', files: { '.env': 'APP_NAME=x\n' }, expect: 'block', envFile: '.env' },
    { name: '.env.production committed', files: { 'web/.env.production': 'A=1\n' }, expect: 'block', envFile: 'web/.env.production' },
    { name: '.env in a folder with non-ASCII letters', files: { 'știri/.env': 'A=1\n' }, expect: 'block', envFile: 'știri/.env' },
    { name: '.env.example / .testing / .dist / .sample pass', files: { '.env.example': 'APP_KEY=\n', '.env.testing': 'DB_DATABASE=t\n', '.env.dist': 'A=\n', 'web/.env.sample': 'B=\n' }, expect: 'pass' },
    { name: 'false positive marked gitleaks:allow', files: { 't.js': `const fake = '${K.ghp}'; // gitleaks:allow\n` }, expect: 'pass' },
    { name: 'sk- and AIza in prose', files: { 'README.md': 'Use sk-learn and the AIza prefix docs.\n' }, expect: 'pass' },
    { name: 'binary file', files: { 'b.bin': Buffer.concat([Buffer.from([0, 1, 2, 0]), Buffer.from(K.ghp)]) }, expect: 'pass' },
    { name: 'two files, both named', files: { 'a.js': `x='${K.ghp}'\n`, 'b.js': `y='${K.google}'\n` }, expect: 'block', file: 'a.js', line: 1, kind: 'GitHub token', also: { file: 'b.js', kind: 'Google API key' } },
    { name: 'secret removed, nothing added', before: { 's.txt': `k=${K.ghp}\nok\n` }, files: { 's.txt': 'ok\n' }, expect: 'pass' },
    { name: 'line number in a modified file', before: { 'm.txt': 'l1\nl2\nl3\nl4\n' }, files: { 'm.txt': `l1\nl2\nl3\nl4\nl5\nk=${K.ghp}\n` }, expect: 'block', file: 'm.txt', line: 6, kind: 'GitHub token' },
    { name: 'main-branch block still first (CLAUDECODE)', branch: 'main', claude: true, files: { 'a.txt': 'x\n' }, expect: 'block', has: ["commit on 'main' blocked"] },
    { name: 'repo own hook still runs after a clean scan', ownHook: 'echo own-hook-ran >&2; exit 1', files: { 'a.txt': 'x\n' }, expect: 'block', has: ['own-hook-ran'] },
    { name: 'own hook not reached when a secret is found', ownHook: 'echo own-hook-ran >&2; exit 0', files: { 'a.txt': `${K.ghp}\n` }, expect: 'block', file: 'a.txt', line: 1, kind: 'GitHub token', not: ['own-hook-ran'] },
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
function checks(c, mode) {
    const has = [...(c.has || [])];
    const re = [];
    const not = [...(c.not || [])];
    const finding = (f) => {
        if (mode === 'gitleaks' && !c.builtinAlways) re.push(new RegExp(`File:\\s+${esc(f.file)}\\b`), ...(f.line ? [new RegExp(`Line:\\s+${f.line}\\b`)] : []));
        else has.push(f.line ? `${f.file}:${f.line}  ${f.kind}` : `${f.file}:`);
    };
    if (c.file) finding(c);
    if (c.also) finding(c.also);
    if (c.envFile) has.push(`${c.envFile}  .env file`);
    if (c.secret) not.push(c.secret);
    if (c.expect === 'pass' || c.file || c.envFile) not.push(mode === 'gitleaks' ? 'gitleaks not found' : 'RuleID');
    if (mode === 'builtin' && c.expect === 'pass') has.push('gitleaks not found');
    return { has, re, not };
}

let fails = 0, total = 0;
const report = (name, problems) => {
    total++;
    if (problems.length) fails++;
    console.log(`${problems.length ? 'FAIL' : 'OK  '} ${name}${problems.length ? ` | ${problems.join('; ')}` : ''}`);
};
const times = { gitleaks: [], builtin: [] };
const modes = glDir ? ['gitleaks', 'builtin'] : ['builtin'];
if (!glDir) console.log('SKIP gitleaks cases: gitleaks not installed (built-in patterns tested only)');
for (const mode of modes) {
    const envMode = mode === 'gitleaks' ? envGl : envNoGl;
    CASES.forEach((c, i) => {
        const dir = repo(`${mode}-${i + 1}`, c.branch);
        if (c.before) { put(dir, c.before); git(dir, ['commit', '-q', '--no-verify', '-m', 'before']); }
        if (c.ownHook) {
            const own = path.join(dir, '.git', 'hooks', 'pre-commit');
            fs.writeFileSync(own, `#!/bin/sh\n${c.ownHook}\n`);
            fs.chmodSync(own, 0o755);
        }
        put(dir, c.files);
        const env = { ...envMode, ...(c.claude ? { CLAUDECODE: '1' } : {}) };
        const t0 = Date.now();
        const p = spawnSync(bash, [hook], { cwd: dir, encoding: 'utf8', env, timeout: 60000 });
        times[mode].push(Date.now() - t0);
        const err = String(p.stderr || '') + String(p.stdout || '');
        const problems = [];
        const got = p.status === 0 ? 'pass' : 'block';
        if (got !== c.expect) problems.push(`expected ${c.expect}, got exit ${p.status}`);
        if (c.expect === 'block' && !err.trim()) problems.push('blocked without a message');
        const k = checks(c, mode);
        for (const h of k.has) if (!err.includes(h)) problems.push(`missing "${h}"`);
        for (const r of k.re) if (!r.test(err)) problems.push(`missing ${r}`);
        for (const n of k.not) if (err.includes(n)) problems.push(`output shows "${n.slice(0, 24)}"`);
        if (problems.length) problems.push(`output: ${err.trim().replace(/\s+/g, ' ').slice(0, 300)}`);
        report(`[${mode}] ${c.name}`, problems);
    });
}

// A real `git commit` through a repo-local core.hooksPath that leads to the hook under test.
for (const mode of modes) {
    const env = mode === 'gitleaks' ? envGl : envNoGl;
    const dir = repo(`real-commit-${mode}`);
    git(dir, ['config', 'core.hooksPath', fwd(hooksDir)]);
    put(dir, { 'leak.txt': `k=${K.ghp}\n` });
    let p = git(dir, ['commit', '-q', '-m', 'leak'], env);
    const out = String(p.stderr) + String(p.stdout);
    report(`[${mode}] real git commit with a token is refused`, [
        ...(p.status === 0 ? ['commit went through'] : []),
        ...(/leak\.txt/.test(out) ? [] : [`output: ${out.trim().slice(0, 200)}`]),
    ]);
    put(dir, { 'leak.txt': 'clean\n' });
    p = git(dir, ['commit', '-q', '-m', 'clean'], env);
    report(`[${mode}] real git commit without a secret goes through`, p.status === 0 ? [] : [`exit ${p.status}: ${String(p.stderr).trim().slice(0, 200)}`]);
}

const ms = (a) => (a.length ? `${Math.min(...a)}-${Math.max(...a)} ms, median ${a.slice().sort((x, y) => x - y)[a.length >> 1]} ms` : '-');
if (fails) console.log(`\nwork folder kept: ${fwd(work)}`);
else fs.rmSync(work, { recursive: true, force: true });
console.log(`\nHook time: gitleaks ${ms(times.gitleaks)}; built-in ${ms(times.builtin)}`);
console.log(`Result: ${total - fails} OK, ${fails} FAIL (bash: ${bash}; hooks: ${fwd(src)})`);
process.exit(fails ? 1 : 0);
