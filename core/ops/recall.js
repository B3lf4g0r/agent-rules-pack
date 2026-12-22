// Search old Claude Code sessions on this machine: the user's prompts and the
// assistant's text replies (never tool calls or tool output), redacted on output.
// Usage: node recall.js <words...> [--project <part of folder name>] [--since YYYY-MM-DD]
//                       [--who user|agent|all] [--max N]
// Every word must appear in the same message (case and Romanian diacritics ignored).
// Prints newest first: date, project folder, full session id (for `claude --resume <id>`), snippet.
// Sessions are read from $CLAUDE_CONFIG_DIR/projects, or ~/.claude/projects when it is not set.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { redact } = require('./redact');

const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const PROJECTS = path.join(CONFIG_DIR, 'projects');
const SNIPPET = 320;

function parseArgs(argv) {
  const o = { words: [], project: null, since: null, who: 'all', max: 20 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') o.project = argv[++i];
    else if (a === '--since') o.since = new Date(argv[++i]);
    else if (a === '--who') o.who = argv[++i];
    else if (a === '--max') o.max = parseInt(argv[++i], 10) || 20;
    else o.words.push(a);
  }
  return o;
}

function fold(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(b => b && b.type === 'text').map(b => b.text).join('\n');
}

function listSessions(dir, projectFilter) {
  const res = [];
  for (const p of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!p.isDirectory()) continue;
    if (projectFilter && !fold(p.name).includes(fold(projectFilter))) continue;
    const pd = path.join(dir, p.name);
    for (const f of fs.readdirSync(pd, { withFileTypes: true })) {
      // top-level session files only; subagent transcripts are briefs, not the user's words
      if (f.isFile() && f.name.endsWith('.jsonl')) res.push({ project: p.name, file: path.join(pd, f.name) });
    }
  }
  return res;
}

function snippet(text, foldedWords) {
  // redacted before the cut, which could part "password:" from its value
  const flat = redact(text.replace(/\s+/g, ' '));
  const at = Math.max(0, fold(flat).indexOf(foldedWords[0]));
  const start = Math.max(0, at - Math.floor(SNIPPET / 3));
  const cut = flat.slice(start, start + SNIPPET);
  return (start > 0 ? '…' : '') + cut + (start + SNIPPET < flat.length ? '…' : '');
}

async function scan({ project, file }, o, words, hits) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    if (!r.message || r.isMeta) continue;
    const who = r.type === 'user' ? 'user' : r.type === 'assistant' ? 'agent' : null;
    if (!who || (o.who !== 'all' && o.who !== who)) continue;
    const c = r.message.content;
    if (Array.isArray(c) && c.some(b => b && b.type === 'tool_result')) continue;
    let t = textOf(c);
    if (!t) continue;
    if (/<command-name>\s*\/?recall\b/.test(t)) continue; // the searches themselves
    t = t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '');
    const ft = fold(t);
    if (!words.every(w => ft.includes(w))) continue;
    const ts = r.timestamp ? new Date(r.timestamp) : null;
    if (o.since && ts && ts < o.since) continue;
    hits.push({ ts, project, session: r.sessionId || path.basename(file, '.jsonl'), who, text: snippet(t, words) });
  }
}

(async () => {
  const o = parseArgs(process.argv.slice(2));
  if (!o.words.length) {
    console.error('usage: node recall.js <words...> [--project X] [--since YYYY-MM-DD] [--who user|agent|all] [--max N]');
    process.exit(2);
  }
  if (!fs.existsSync(PROJECTS)) {
    console.error(`recall: no session folder at ${PROJECTS}`);
    process.exit(2);
  }
  const words = o.words.map(fold);
  const sessions = listSessions(PROJECTS, o.project);
  const hits = [];
  for (const s of sessions) {
    try { await scan(s, o, words, hits); } catch (e) { console.error('skip', s.file, e.message); }
  }
  hits.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  console.log(`query: ${o.words.join(' ')} | sessions scanned: ${sessions.length} | hits: ${hits.length} | shown: ${Math.min(hits.length, o.max)}`);
  for (const h of hits.slice(0, o.max)) {
    console.log(`\n[${h.ts ? h.ts.toISOString().slice(0, 16).replace('T', ' ') : '?'}] ${h.project} | ${h.session} | ${h.who}`);
    console.log('  ' + h.text);
  }
})();
