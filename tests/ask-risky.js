#!/usr/bin/env node
'use strict';
// Cases for ask-risky.sh: services, containers and root in WSL ask; everything else, and root commands that only read,
// stay silent. Each case feeds the hook one PreToolUse JSON object, the way Claude Code does. Nothing in the cases runs.
//
//   node tests/ask-risky.js                 the pack's hook (../core/hooks/ask-risky.sh)
//   node tests/ask-risky.js --hook <file>   another copy
// Bash: $GUARD_BASH, else Git Bash on Windows (plain "bash" there may be WSL's), else bash on PATH.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const fwd = (p) => p.replace(/\\/g, '/');
const argHook = process.argv.indexOf('--hook');
const hook = argHook > 0 ? path.resolve(process.argv[argHook + 1]) : path.join(__dirname, '..', 'core', 'hooks', 'ask-risky.sh');
if (!fs.existsSync(hook)) { console.error(`setup: hook ${hook} not found`); process.exit(2); }
const bash = process.env.GUARD_BASH
  || (process.platform === 'win32'
    ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find((p) => fs.existsSync(p))
    : 'bash');
if (!bash) { console.error('setup: Git Bash not found; set GUARD_BASH'); process.exit(2); }

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-risky-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
fs.writeFileSync(path.join(work, 'risky.sh'), '#!/bin/sh\nsystemctl restart nginx\n');
fs.writeFileSync(path.join(work, 'plain.sh'), '#!/bin/sh\necho hello\n');

const R = 'wsl -u root -- ';
const CASES = [
  // services, containers, scripts
  ['pass', 'ls -la'],
  ['pass', 'systemctl status nginx'],
  ['ask', 'systemctl restart nginx'],
  ['ask', 'service nginx stop'],
  ['ask', 'machinectl start box'],
  ['ask', 'systemd-nspawn -D /srv/box'],
  ['ask', 'bash risky.sh'],
  ['pass', 'cat risky.sh'],
  ['pass', 'bash plain.sh'],
  // root in WSL, reading only
  ['pass', `${R}ls -la /etc`],
  ['pass', `${R}sh -c "ls /etc && df -h"`],
  ['pass', `${R}cat /etc/hosts 2>/dev/null | grep -c local 2>&1`],
  ['pass', `${R}command -v nginx`],
  ['pass', `${R}date`],
  ['pass', `${R}date -u +%F`],
  ['pass', `${R}date -d yesterday '+%F %T'`],
  ['pass', `${R}hostname -I`],
  ['pass', `${R}sort -u -k2 /etc/hosts`],
  ['pass', `${R}uniq -c /etc/hosts`],
  ['pass', `${R}journalctl -u nginx --since today`],
  ['pass', `${R}ss -ltnp`],
  ['pass', `${R}tree -L 2 /etc`],
  ['pass', `${R}sed -n '1,20p' /etc/hosts`],
  ['pass', `${R}ip -br addr show dev eth0`],
  ['pass', `${R}ip route`],
  ['pass', `${R}find /etc -name hosts`],
  // root in WSL, writing or running something else
  ['ask', `${R}rm -rf /srv/x`],
  ['ask', `${R}sh -c "command rm -rf /srv/x"`],
  ['ask', `${R}awk 'BEGIN { system("id") }'`],
  ['ask', `${R}sort -o /etc/hosts /tmp/x`],
  ['ask', `${R}sort -uo /etc/hosts /tmp/x`],
  ['ask', `${R}sort --output=/etc/hosts /tmp/x`],
  ['ask', `${R}sort --compress-program=/tmp/x /tmp/y`],
  ['ask', `${R}date -s 12:00`],
  ['ask', `${R}date 122212002026`],
  ['ask', `${R}hostname box`],
  ['ask', `${R}hostname -F /tmp/name`],
  ['ask', `${R}uniq /tmp/x /etc/hosts`],
  ['ask', `${R}journalctl --vacuum-size=1M`],
  ['ask', `${R}journalctl --rotate`],
  ['ask', `${R}ss -K dst 10.0.0.1`],
  ['ask', `${R}tree -o /etc/hosts`],
  ['ask', `${R}sed -n 'w /etc/x' /tmp/y`],
  ['ask', `${R}sed -n '1e id' /tmp/y`],
  ['ask', `${R}ip link s eth0 down`],
  ['ask', `${R}ip -b /tmp/batch`],
  ['ask', `${R}find /srv -ok rm {} +`],
  ['ask', `${R}find /srv -fls /etc/x`],
  ['ask', `${R}ls 2>/etc/x`],
  ['ask', `${R}sh -c "ls & reboot"`],
  ['ask', `${R}bash -c "cat <(reboot)"`],
  ['ask', `${R}reboot; wsl -u root -- ls`],
  ['ask', `${R}rm /srv/x -u root ls`],
  ['ask', 'echo reboot | wsl -u root'],
];

function run(cmd) {
  const input = JSON.stringify({ session_id: 's', cwd: fwd(work), hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: cmd, description: 'case' } });
  return new Promise((resolve) => {
    const p = spawn(bash, [fwd(hook)], { cwd: work, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => resolve(`error ${e.message}`));
    p.on('close', (code) => {
      if (code !== 0 || err.trim()) return resolve(`exit ${code}: ${err.trim()}`);
      if (!out.trim()) return resolve('pass');
      try { resolve(JSON.parse(out).hookSpecificOutput.permissionDecision); } catch { resolve(`bad output: ${out}`); }
    });
    p.stdin.end(input);
  });
}

(async () => {
  const got = [];
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < CASES.length) { const i = next++; got[i] = await run(CASES[i][1]); }
  }));
  let fail = 0;
  console.log(`hook: ${hook}`);
  CASES.forEach(([want, cmd], i) => {
    if (got[i] !== want) fail++;
    console.log(`${got[i] === want ? 'OK  ' : 'FAIL'} want ${want.padEnd(4)} got ${got[i].padEnd(4)} ${cmd}`);
  });
  console.log(`Result: ${CASES.length - fail} OK, ${fail} FAIL`);
  process.exitCode = fail ? 1 : 0;
})();
