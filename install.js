#!/usr/bin/env node
'use strict';
// Installs the pack into a Claude Code config folder (default ~/.claude).
//
//   node install.js                 install, asking before any file that already exists and differs
//   node install.js --dry-run       show what would change, change nothing
//   node install.js --target <dir>  another config folder (a test HOME, a second profile)
//   node install.js --with-wsl      also the optional WSL helpers (optional/wsl)
//   node install.js --no-settings   do not touch settings.json
//   node install.js --no-git        do not offer to set git's core.hooksPath
//
// A replaced file is first saved as <file>.bak-<time>. settings.json is merged, never replaced:
// a hook whose script (hooks/<file>) already runs for the same event and matcher is skipped, however its
// command is written; the rest is added, the old file is backed up.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const PACK = __dirname;
const args = { target: path.join(os.homedir(), '.claude') };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--target') {
    const v = process.argv[++i];
    if (!v || v.startsWith('--')) { console.error('install: --target needs a folder'); process.exit(2); }
    args.target = path.resolve(v);
  }
  else if (a === '--dry-run') args.dry = true;
  else if (a === '--with-wsl') args.wsl = true;
  else if (a === '--no-settings') args.noSettings = true;
  else if (a === '--no-git') args.noGit = true;
  else { console.error(`install: unknown argument ${a}`); process.exit(2); }
}
const T = args.target;
const fwd = (p) => p.replace(/\\/g, '/');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const log = (s) => console.log(s);
const counts = { added: 0, same: 0, replaced: 0, kept: 0 };
// Notes the user turned off: memory-templates/skip.txt, one file name per line.
const skipFile = path.join(T, 'memory-templates', 'skip.txt');
const skip = new Set(fs.existsSync(skipFile) ? fs.readFileSync(skipFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : []);

// One line queue for every question, so piped answers ("y\nn\n") work as well as a terminal.
const rl = readline.createInterface({ input: process.stdin });
const lines = [];
const waiters = [];
let closed = false;
rl.on('line', (l) => (waiters.length ? waiters.shift()(l) : lines.push(l)));
rl.on('close', () => { closed = true; while (waiters.length) waiters.shift()(''); });
function ask(q) {
  process.stdout.write(`${q} [y/N] `);
  if (lines.length) { const l = lines.shift(); log(l); return Promise.resolve(/^y/i.test(l)); }
  if (closed) { log('(no answer: no)'); return Promise.resolve(false); }
  return new Promise((res) => waiters.push((l) => res(/^y/i.test(l))));
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p) : [p];
  });
}

async function copyFile(src, dest) {
  const rel = fwd(path.relative(T, dest));
  const data = fs.readFileSync(src);
  if (fs.existsSync(dest)) {
    if (Buffer.compare(fs.readFileSync(dest), data) === 0) { counts.same++; return; }
    if (args.dry) { log(`would ask: ${rel} differs`); return; }
    if (!(await ask(`${rel} exists and differs. Replace it (a backup is kept)?`))) { counts.kept++; return false; }
    fs.copyFileSync(dest, `${dest}.bak-${stamp}`);
    counts.replaced++;
  } else {
    if (args.dry) { log(`would add: ${rel}`); return; }
    counts.added++;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, data);
  if (/\.(sh)$/.test(dest) || /git-hooks[\\/][a-z-]+$/.test(dest)) fs.chmodSync(dest, 0o755);
  return true;
}

async function copyTree(srcDir, destDir) {
  for (const f of listFiles(srcDir)) await copyFile(f, path.join(destDir, path.relative(srcDir, f)));
}

// index-lines.txt is shared by core and optional notes: append the lines whose file is not listed yet nor skipped.
function mergeIndex(src, dest) {
  if (!fs.existsSync(src)) return;
  const have = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : '';
  const names = new Set([...skip, ...have.split(/\r?\n/).map((l) => l.split('|')[0]).filter(Boolean)]);
  const add = fs.readFileSync(src, 'utf8').split(/\r?\n/).filter((l) => l && !names.has(l.split('|')[0]));
  if (!add.length) return;
  if (args.dry) { log(`would add ${add.length} line(s) to ${fwd(path.relative(T, dest))}`); return; }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, have + (have && !have.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n');
}

function has(cmd, argv) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

// The pack script a hook runs and its arguments, whatever the quotes or path form; else the exact command.
function hookScript(h) {
  const m = /[\\/]hooks[\\/]([\w.-]+\.(?:sh|js|php))(?:["']|(?=\s)|$)(.*)$/.exec(h.command || '');
  return m ? { key: `hooks/${m[1]}`, args: m[2].trim() } : { key: h.command, args: '' };
}
const matcherOf = (g) => g.matcher || '*';

// Fields that decide what happens when a hook fails: memory-guard without onFailure lets the call through.
const FIELDS = ['timeout', 'onFailure'];
async function alignFields(where, yours, pack) {
  const diff = FIELDS.filter((k) => pack[k] !== undefined && yours[k] !== pack[k]);
  if (!diff.length) return false;
  const show = (h) => diff.map((k) => `${k} ${h[k] === undefined ? 'not set' : h[k]}`).join(', ');
  const text = `${where}: ${hookScript(yours).key} has ${show(yours)}; the pack uses ${show(pack)}.`;
  if (args.dry) { log(`would ask: ${text}`); return false; }
  if (!(await ask(`${text} Change it?`))) return false;
  for (const k of diff) yours[k] = pack[k];
  return true;
}

async function mergeSettings() {
  const file = path.join(T, 'settings.json');
  let settings = {};
  if (fs.existsSync(file)) {
    try { settings = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
      log(`settings.json is not valid JSON (${e.message}); hooks NOT added. Fix it and run again.`);
      return;
    }
  }
  const php = has('php', ['-v']);
  const tpl = fs.readFileSync(path.join(PACK, 'settings-hooks.json'), 'utf8').split('<CLAUDE_DIR>').join(fwd(T));
  const wanted = JSON.parse(tpl).hooks;
  settings.hooks = settings.hooks || {};
  const odd = Object.keys(wanted).filter((e) => settings.hooks[e] !== undefined && !Array.isArray(settings.hooks[e]));
  if (odd.length) { log(`settings.json: hooks.${odd.join(', hooks.')} is not a list; hooks NOT added. Fix it and run again.`); return; }
  const added = [];
  const skipped = [];
  let changed = 0;
  for (const [event, groups] of Object.entries(wanted)) {
    const cur = (settings.hooks[event] = settings.hooks[event] || []);
    for (const g of groups) {
      const known = cur.filter((x) => matcherOf(x) === matcherOf(g)).flatMap((x) => x.hooks || []);
      const fresh = [];
      for (const h of g.hooks) {
        const want = hookScript(h);
        const yours = known.filter((k) => hookScript(k).key === want.key);
        if (yours.length) {
          const same = yours.find((k) => hookScript(k).args === want.args);
          if (!same) log(`kept yours: ${yours[0].command}`);
          if (await alignFields(`${event} [${matcherOf(g)}]`, same || yours[0], h)) changed++;
        } else if (!php && /^php /.test(h.command)) skipped.push(`${event}: ${h.command} (php not found)`);
        else fresh.push(h);
      }
      if (!fresh.length) continue;
      let target = cur.find((x) => matcherOf(x) === matcherOf(g));
      if (!target) { target = g.matcher ? { matcher: g.matcher, hooks: [] } : { hooks: [] }; cur.push(target); }
      target.hooks = target.hooks || [];
      for (const h of fresh) { target.hooks.push(h); added.push(`${event}${g.matcher ? ` [${g.matcher}]` : ''}: ${h.command}`); }
    }
  }
  for (const s of skipped) log(`skipped hook: ${s}`);
  if (!added.length) log('settings.json: every hook is already there');
  else log(`settings.json: ${args.dry ? 'would add' : 'adding'} ${added.length} hook(s):`);
  for (const a of added) log(`  + ${a}`);
  if (changed) log(`settings.json: ${changed} hook(s) changed`);
  if (!added.length && !changed) return;
  if (args.dry) return;
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-${stamp}`);
  const text = JSON.stringify(settings, null, 2) + '\n';
  JSON.parse(text);
  fs.writeFileSync(file, text);
}

async function gitHooksPath() {
  const dir = fwd(path.join(T, 'git-hooks'));
  const cur = spawnSync('git', ['config', '--global', '--get', 'core.hooksPath'], { encoding: 'utf8' });
  if (cur.error) { log('git not found; git hooks copied but not enabled'); return; }
  const now = (cur.stdout || '').trim();
  if (now === dir) { log('git core.hooksPath already points at the pack hooks'); return; }
  const note = now ? ` (it replaces the current value ${now}; per-repo .git/hooks stop running)` : ' (per-repo .git/hooks stop running)';
  if (args.dry) { log(`would ask: set git core.hooksPath to ${dir}${note}`); return; }
  log('The git hooks: branch rules act only inside Claude Code; the secret scan runs on every commit, yours included.');
  if (await ask(`Set git's global core.hooksPath to ${dir}${note}?`)) {
    const set = spawnSync('git', ['config', '--global', 'core.hooksPath', dir], { encoding: 'utf8' });
    if (set.status === 0) log('core.hooksPath set');
    else {
      log(`core.hooksPath NOT set, so the git hooks are not active: ${(set.stderr || String(set.error || '')).trim()}`);
      log(`Fix that, then run: git config --global core.hooksPath "${dir}"`);
    }
  } else log(`git hooks not enabled. Later: git config --global core.hooksPath "${dir}"`);
}

(async () => {
  log(`Installing into ${fwd(T)}${args.dry ? ' (dry run)' : ''}`);
  for (const [cmd, why] of [['node', 'every .js hook'], ['bash', 'the .sh hooks and git hooks'], ['php', 'decision-lookup and branch-guard'], ['gitleaks', 'the secret scan (a built-in fallback is used without it)'], ['shellcheck', 'post-edit (silent without it)']]) {
    if (!has(cmd, ['--version']) && !has(cmd, ['-v']) && !has(cmd, ['version'])) log(`note: ${cmd} not found, needed for ${why}`);
  }
  const core = path.join(PACK, 'core');
  for (const d of ['hooks', 'git-hooks', 'agents', 'commands', 'skills', 'ops']) await copyTree(path.join(core, d), path.join(T, d));
  for (const f of listFiles(path.join(core, 'memory-templates')).filter((f) => !f.endsWith('index-lines.txt'))) {
    if (skip.has(path.basename(f))) { log(`skipped (skip.txt): ${path.basename(f)}`); continue; }
    await copyFile(f, path.join(T, 'memory-templates', path.basename(f)));
  }
  mergeIndex(path.join(core, 'memory-templates', 'index-lines.txt'), path.join(T, 'memory-templates', 'index-lines.txt'));
  // Your own CLAUDE.md stays yours unless you say so; the pack's then lands next to it.
  if ((await copyFile(path.join(core, 'CLAUDE.md'), path.join(T, 'CLAUDE.md'))) === false) {
    await copyFile(path.join(core, 'CLAUDE.md'), path.join(T, 'CLAUDE.pack.md'));
    log('CLAUDE.md kept. The pack rules are in CLAUDE.pack.md: add the line "@CLAUDE.pack.md" to your CLAUDE.md to load them.');
  }
  if (args.wsl) {
    const w = path.join(PACK, 'optional', 'wsl');
    await copyTree(path.join(w, 'scripts'), path.join(T, 'ops'));
    for (const f of listFiles(path.join(w, 'memory-templates')).filter((f) => !f.endsWith('index-lines.txt'))) {
      if (skip.has(path.basename(f))) { log(`skipped (skip.txt): ${path.basename(f)}`); continue; }
      await copyFile(f, path.join(T, 'memory-templates', path.basename(f)));
    }
    mergeIndex(path.join(w, 'memory-templates', 'index-lines.txt'), path.join(T, 'memory-templates', 'index-lines.txt'));
    await copyFile(path.join(w, 'RULES.md'), path.join(T, 'WSL-RULES.md'));
    log('WSL rules are in WSL-RULES.md: add the line "@WSL-RULES.md" to your CLAUDE.md to load them.');
  }
  log(`files: ${counts.added} added, ${counts.same} unchanged, ${counts.replaced} replaced (backed up), ${counts.kept} kept as they were`);
  if (!args.noSettings) await mergeSettings();
  if (!args.noGit) await gitHooksPath();
  rl.close();
  log('Done. Restart Claude Code so it loads the hooks.');
})().catch((e) => { console.error(`install: ${e.stack || e}`); process.exit(1); });
