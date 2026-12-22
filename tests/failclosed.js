#!/usr/bin/env node
'use strict';
// Fail-closed cases for memory-guard.sh.
//
// Each case gives the hook a throwaway HOME under the system temp folder holding rules files that are missing,
// broken or fine, feeds it one PreToolUse JSON object the way Claude Code does, and checks the decision and a
// fragment of the reason. Also checks the @local exception with and without MEMORY_GUARD_REMOTE_HOSTS.
//
//   node failclosed.js                 the pack's hook (../core/hooks/memory-guard.sh)
//   node failclosed.js --hook <file>   another copy of memory-guard.sh
// Exit code: 0 all OK, 1 at least one FAIL, 2 setup error.
// Bash: $GUARD_BASH, else Git Bash on Windows (plain "bash" there may be WSL's), else bash on PATH.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

function die(msg) { console.error(`failclosed.js: ${msg}`); process.exit(2); }

let hook = path.join(__dirname, '..', 'core', 'hooks', 'memory-guard.sh');
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--hook' && i + 1 < process.argv.length) hook = path.resolve(process.argv[++i]);
  else die(`unknown argument ${process.argv[i]}`);
}
if (!fs.existsSync(hook)) die(`hook not found: ${hook}`);
const bash = process.env.GUARD_BASH
  || (process.platform === 'win32'
    ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find((p) => fs.existsSync(p))
    : 'bash');
if (!bash) die('Git Bash not found; set GUARD_BASH');
const fwd = (p) => p.replace(/\\/g, '/');

const OK_DENY = '. ;; rm[[:space:]]+-rf ;; deny ;; no rm -rf here';
const OK_ASK = '. ;; git[[:space:]]+push ;; ask ;; a push "needs" a\\b yes';
const BAD_RE = '. ;; foo(bar ;; deny ;; broken regex';
const BAD_ASK = '. ;; foo[z-a] ;; ask ;; broken ask regex';
const BAD_SCOPE = 'proj(x ;; anything ;; deny ;; broken scope';
const BAD_PREFIX = '@lokal . ;; anything ;; deny ;; misspelt prefix';
const LOCAL_OK = '@local . ;; systemctl +restart ;; deny ;; local restart';
const TOOLS_OK = '. ;; "file_path"[[:space:]]*:[[:space:]]*"[^"]*secret\\.txt" ;; deny ;; not this file';
const TOOLS_BAD = '. ;; "file_path"(oops ;; deny ;; broken tools regex';
const rules = (...lines) => `# test rules\n${lines.join('\n')}\n`;
const REMOTE = { MEMORY_GUARD_REMOTE_HOSTS: 'example-host|lab-[0-9]+' };

// rules / tools: file content, or null for a missing file. expect: pass | deny | ask. has: reason fragment.
// env: extra environment for the hook.
const CASES = [
  { name: 'command rules missing', tool: 'Bash', cmd: 'ls', rules: null, tools: '', expect: 'deny', has: 'memory-guard.rules is missing' },
  { name: 'tools rules missing (Edit asks)', tool: 'Edit', file: 'a.txt', rules: '', tools: null, expect: 'ask', has: 'memory-guard-tools.rules is missing' },
  { name: 'invalid deny regex', tool: 'Bash', cmd: 'ls', rules: rules(BAD_RE), tools: '', expect: 'deny', has: 'line 2 of' },
  { name: 'invalid regex after a matching deny', tool: 'Bash', cmd: 'rm -rf x', rules: rules(OK_DENY, BAD_RE), tools: '', expect: 'deny', has: 'no rm -rf here' },
  { name: 'invalid regex before a matching deny', tool: 'Bash', cmd: 'rm -rf x', rules: rules(BAD_RE, OK_DENY), tools: '', expect: 'deny', has: 'line 2 of' },
  { name: 'invalid cwd regex', tool: 'Bash', cmd: 'ls', rules: rules(BAD_SCOPE), tools: '', expect: 'deny', has: 'line 2 of' },
  { name: 'invalid ask regex, no deny match', tool: 'Bash', cmd: 'ls', rules: rules(OK_DENY, BAD_ASK), tools: '', expect: 'deny', has: 'line 3 of' },
  { name: 'unknown @ prefix', tool: 'Bash', cmd: 'ls', rules: rules(BAD_PREFIX), tools: '', expect: 'deny', has: 'line 2 of' },
  { name: '@local rule, local command', tool: 'Bash', cmd: 'systemctl restart x', rules: rules(LOCAL_OK), tools: '', expect: 'deny', has: 'local restart' },
  { name: '@local rule, ssh to a listed host', tool: 'Bash', cmd: 'ssh example-host "systemctl restart x"', rules: rules(LOCAL_OK), tools: '', env: REMOTE, expect: 'pass' },
  { name: '@local rule, ssh to a host matching the ERE', tool: 'Bash', cmd: "ssh root@lab-2 'systemctl restart x'", rules: rules(LOCAL_OK), tools: '', env: REMOTE, expect: 'pass' },
  { name: '@local rule, ssh to a host not listed', tool: 'Bash', cmd: 'ssh other-host "systemctl restart x"', rules: rules(LOCAL_OK), tools: '', env: REMOTE, expect: 'deny', has: 'local restart' },
  { name: '@local rule, no remote hosts set', tool: 'Bash', cmd: 'ssh example-host "systemctl restart x"', rules: rules(LOCAL_OK), tools: '', expect: 'deny', has: 'local restart' },
  { name: 'invalid tools regex (Edit asks)', tool: 'Edit', file: 'a.txt', rules: '', tools: rules(TOOLS_BAD), expect: 'ask', has: 'line 2 of' },
  { name: 'valid rules, no match', tool: 'Bash', cmd: 'ls -la', rules: rules(OK_DENY, OK_ASK), tools: '', expect: 'pass' },
  { name: 'invalid regex among valid ones, no match', tool: 'Bash', cmd: 'ls', rules: rules(OK_DENY, BAD_RE, '. ;; baz)?qux ;; deny ;; closes nothing', OK_ASK), tools: '', expect: 'deny', has: 'line 3 of' },
  { name: 'last rule without a final newline', tool: 'Bash', cmd: 'rm -rf x', rules: rules(OK_DENY).trimEnd(), tools: '', expect: 'deny', has: 'no rm -rf here' },
  { name: 'rule of another project does not apply', tool: 'Bash', cmd: 'rm -rf x', rules: rules('no-such-project ;; rm ;; deny ;; other project'), tools: '', expect: 'pass' },
  { name: '@cmd rule does not judge the description', tool: 'Bash', cmd: 'ls', rules: rules('@cmd . ;; failclosed ;; deny ;; description judged'), tools: '', expect: 'pass' },
  { name: 'valid ask match, quotes and backslash in reason', tool: 'Bash', cmd: 'git push', rules: rules(OK_DENY, OK_ASK), tools: '', expect: 'ask', has: 'a push "needs" a\\b yes' },
  { name: 'valid tools deny match', tool: 'Write', file: 'C:/x/secret.txt', rules: '', tools: rules(TOOLS_OK), expect: 'deny', has: 'not this file' },
  { name: 'valid tools rules, no match', tool: 'Write', file: 'C:/x/other.txt', rules: '', tools: rules(TOOLS_OK), expect: 'pass' },
];

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-failclosed-'));
let fails = 0;
console.log(`hook: ${hook}`);
CASES.forEach((c, i) => {
  const home = path.join(work, String(i + 1));
  const dir = path.join(home, '.claude', 'hooks');
  fs.mkdirSync(dir, { recursive: true });
  if (c.rules !== null) fs.writeFileSync(path.join(dir, 'memory-guard.rules'), c.rules);
  if (c.tools !== null) fs.writeFileSync(path.join(dir, 'memory-guard-tools.rules'), c.tools);
  const toolInput = c.tool === 'Bash' ? { command: c.cmd, description: 'failclosed case' } : { file_path: c.file, content: 'x' };
  const input = JSON.stringify({
    session_id: 'guard-failclosed', cwd: fwd(__dirname), permission_mode: 'default',
    hook_event_name: 'PreToolUse', tool_name: c.tool, tool_input: toolInput, tool_use_id: `toolu_fc_${i + 1}`,
  });
  const env = { ...process.env, HOME: fwd(home), ...(c.env || {}) };
  if (!c.env) delete env.MEMORY_GUARD_REMOTE_HOSTS;
  const p = spawnSync(bash, [fwd(hook)], { input, encoding: 'utf8', env, windowsHide: true, timeout: 10000 });
  const out = String(p.stdout || '').trim();
  let actual, reason = '';
  if (p.status !== 0) actual = `ERROR exit ${p.status}`;
  else if (out === '') actual = 'pass';
  else {
    try { const j = JSON.parse(out).hookSpecificOutput; actual = j.permissionDecision; reason = String(j.permissionDecisionReason || ''); }
    catch { actual = 'ERROR bad JSON'; }
  }
  const ok = actual === c.expect && (!c.has || reason.includes(c.has));
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${String(i + 1).padStart(2)} ${c.name}: expected ${c.expect}${c.has ? ` ("${c.has}")` : ''}, got ${actual}${reason ? ` | ${reason}` : ''}`);
  if (String(p.stderr || '').trim()) console.log(`     stderr: ${String(p.stderr).trim().slice(0, 200)}`);
});
fs.rmSync(work, { recursive: true, force: true });
console.log(`\nResult: ${CASES.length - fails} OK, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
