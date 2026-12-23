#!/usr/bin/env node
'use strict';
// Checks install.js in a throwaway folder with a throwaway global git config; never touches ~/.claude or your git.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const PACK = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-install-'));
const target = path.join(work, '.claude');
const gitcfg = path.join(work, 'gitconfig');
fs.writeFileSync(gitcfg, '');
const env = { ...process.env, GIT_CONFIG_GLOBAL: gitcfg };
const fwd = (p) => p.replace(/\\/g, '/');
let ok = 0;

function install(answers, ...extra) {
  const r = spawnSync(process.execPath, [path.join(PACK, 'install.js'), '--target', target, ...extra],
    { input: answers, encoding: 'utf8', env });
  assert.strictEqual(r.status, 0, `install exit ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}
function check(name, cond, out) {
  assert.ok(cond, `${name}\n--- output ---\n${out}`);
  console.log(`OK   ${name}`);
  ok++;
}
const settingsFile = path.join(target, 'settings.json');
const commands = () => Object.values(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).hooks)
  .flatMap((groups) => groups.flatMap((g) => g.hooks.map((h) => h.command)));
const wantedCount = Object.values(JSON.parse(fs.readFileSync(path.join(PACK, 'settings-hooks.json'), 'utf8')).hooks)
  .flatMap((groups) => groups.flatMap((g) => g.hooks)).length;
const hasPhp = !spawnSync('php', ['-v']).error;

try {
  // 1. dry run changes nothing
  let out = install('', '--dry-run');
  check('dry run writes nothing', !fs.existsSync(target) && /would add: hooks\/memory-guard\.sh/.test(out), out);

  // 2. fresh install, yes to core.hooksPath
  out = install('y\n');
  check('core files copied', fs.existsSync(path.join(target, 'hooks', 'memory-guard.rules'))
    && fs.existsSync(path.join(target, 'skills', 'brain', 'SKILL.md'))
    && fs.existsSync(path.join(target, 'CLAUDE.md')), out);
  check('no WSL files without --with-wsl', !fs.existsSync(path.join(target, 'ops', 'wsl-run.sh')), out);
  const cmds = commands();
  check(`settings.json has every hook${hasPhp ? '' : ' except the php ones'}`,
    cmds.length === wantedCount - (hasPhp ? 0 : 2), out);
  check('hook paths point into the target', cmds.every((c) => c.includes(fwd(target))), out);
  const hp = spawnSync('git', ['config', '--global', '--get', 'core.hooksPath'], { encoding: 'utf8', env }).stdout.trim();
  check('core.hooksPath set in the throwaway git config', hp === fwd(path.join(target, 'git-hooks')), out);

  // 3. second run: nothing to do, no question asked
  out = install('');
  check('second run: nothing replaced, settings unchanged',
    /0 added, \d+ unchanged, 0 replaced/.test(out) && /every hook is already there/.test(out) && !/\[y\/N\]/.test(out), out);

  // 4. a file of your own that differs is kept when you say no; your own hook stays in settings.json
  fs.writeFileSync(path.join(target, 'CLAUDE.md'), '# my own rules\n');
  const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  s.hooks.Stop[0].hooks = s.hooks.Stop[0].hooks.filter((h) => !/stop-check/.test(h.command));
  s.hooks.Stop[0].hooks.push({ type: 'command', command: 'echo mine' });
  s.model = 'keep-me';
  fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2));
  out = install('n\n');
  check('own CLAUDE.md kept, pack copy beside it',
    fs.readFileSync(path.join(target, 'CLAUDE.md'), 'utf8') === '# my own rules\n'
    && fs.existsSync(path.join(target, 'CLAUDE.pack.md')), out);
  const after = commands();
  check('missing hook added back, own hook and own key kept, backup made',
    after.some((c) => /stop-check/.test(c)) && after.includes('echo mine')
    && JSON.parse(fs.readFileSync(settingsFile, 'utf8')).model === 'keep-me'
    && fs.readdirSync(target).some((f) => f.startsWith('settings.json.bak-')), out);

  // 5. yes replaces and keeps a backup
  out = install('y\n');
  check('yes replaces CLAUDE.md and keeps a backup',
    fs.readFileSync(path.join(target, 'CLAUDE.md'), 'utf8') !== '# my own rules\n'
    && fs.readdirSync(target).some((f) => f.startsWith('CLAUDE.md.bak-')), out);

  // 6. the pack's hooks written another way (no quotes, ~/, own arguments) are recognised, not added again
  const own = JSON.parse(fs.readFileSync(path.join(PACK, 'settings-hooks.json'), 'utf8').split('<CLAUDE_DIR>').join(fwd(target)));
  for (const h of Object.values(own.hooks).flat().flatMap((g) => g.hooks)) {
    h.command = h.command.replace(/"/g, '').replace(/ prompt$/, ' prompt all');
    if (/post-edit/.test(h.command)) h.command = 'node ~/.claude/hooks/post-edit.js';
  }
  own.hooks.Stop[0].hooks.push({ type: 'prompt', prompt: 'mine' });
  const ownText = JSON.stringify(own, null, 2);
  fs.writeFileSync(settingsFile, ownText);
  out = install('');
  check('hooks written another way are not added again', fs.readFileSync(settingsFile, 'utf8') === ownText
    && /every hook is already there/.test(out), out);
  check('own arguments kept and named', (out.match(/kept yours: /g) || []).length === 1
    && /kept yours: php .*decision-lookup\.php prompt all/.test(out), out);

  // the same script under another matcher does not count: memory-guard is wanted for commands and for edits
  own.hooks.PreToolUse = own.hooks.PreToolUse.filter((g) => g.matcher !== 'Edit|Write|Skill');
  fs.writeFileSync(settingsFile, JSON.stringify(own, null, 2));
  out = install('');
  check('a script missing under one matcher is added there', /adding 1 hook\(s\)/.test(out)
    && /\+ PreToolUse \[Edit\|Write\|Skill\]: .*memory-guard\.sh/.test(out), out);

  // a hook of yours without the pack's onFailure: named in a dry run, changed only after a yes
  const guard = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8')).hooks.PreToolUse
    .find((g) => g.matcher === 'Bash|PowerShell').hooks.find((h) => /memory-guard/.test(h.command));
  const weak = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  delete weak.hooks.PreToolUse.find((g) => g.matcher === 'Bash|PowerShell').hooks.find((h) => /memory-guard/.test(h.command)).onFailure;
  fs.writeFileSync(settingsFile, JSON.stringify(weak, null, 2));
  out = install('', '--dry-run');
  check('missing onFailure named in a dry run', /would ask: .*memory-guard\.sh has onFailure not set; the pack uses onFailure block/.test(out) && !guard().onFailure, out);
  out = install('n\n');
  check('missing onFailure kept after a no', !guard().onFailure, out);
  out = install('y\n');
  check('missing onFailure set after a yes', guard().onFailure === 'block' && /1 hook\(s\) changed/.test(out), out);

  // git cannot write its config (a lock left behind): no success message
  fs.writeFileSync(gitcfg, '');
  fs.writeFileSync(`${gitcfg}.lock`, '');
  out = install('y\n');
  fs.unlinkSync(`${gitcfg}.lock`);
  check('failed git config is reported', /core\.hooksPath NOT set/.test(out) && !/core\.hooksPath set/.test(out), out);
  install('y\n');

  // 7. invalid settings.json is left alone
  fs.writeFileSync(settingsFile, '{ "hooks": {}, }');
  out = install('');
  check('invalid settings.json untouched', fs.readFileSync(settingsFile, 'utf8') === '{ "hooks": {}, }'
    && /not valid JSON/.test(out), out);

  // 8. --with-wsl
  out = install('', '--with-wsl');
  check('--with-wsl adds the WSL scripts, note and rules',
    fs.existsSync(path.join(target, 'ops', 'wsl-run.sh'))
    && fs.existsSync(path.join(target, 'memory-templates', 'isolated-test-containers.md'))
    && /isolated-test-containers\.md\|/.test(fs.readFileSync(path.join(target, 'memory-templates', 'index-lines.txt'), 'utf8'))
    && fs.existsSync(path.join(target, 'WSL-RULES.md')), out);

  // 9. a note turned off in skip.txt does not come back, core and WSL alike
  const tplDir = path.join(target, 'memory-templates');
  const indexFile = path.join(tplDir, 'index-lines.txt');
  const off = ['working-rules.md', 'isolated-test-containers.md'];
  for (const n of off) fs.unlinkSync(path.join(tplDir, n));
  fs.writeFileSync(indexFile, fs.readFileSync(indexFile, 'utf8').split('\n').filter((l) => !off.includes(l.split('|')[0])).join('\n'));
  fs.writeFileSync(path.join(tplDir, 'skip.txt'), off.join('\r\n') + '\r\n');
  out = install('', '--with-wsl');
  const listed = fs.readFileSync(indexFile, 'utf8').split('\n').map((l) => l.split('|')[0]);
  check('notes in skip.txt are not added, nor their index lines',
    off.every((n) => !fs.existsSync(path.join(tplDir, n)) && !listed.includes(n) && out.includes(`skipped (skip.txt): ${n}`))
    && listed.includes('reply-language.md'), out);

  console.log(`Result: ${ok} OK, 0 FAIL`);
  fs.rmSync(work, { recursive: true, force: true });
} catch (e) {
  console.log(`FAIL ${e.message}`);
  console.log(`Result: ${ok} OK, 1 FAIL (kept: ${work})`);
  process.exit(1);
}
