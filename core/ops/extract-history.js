// Extract a compact, redacted usage history from ~/.claude/projects/**/*.jsonl.
// Usage: node extract-history.js <projectsDir> <outDir>
// Writes: <outDir>/summary.json, <outDir>/summary.md, <outDir>/prompts/<project>.txt
// A full pass over ~1.5 GB takes about 16 s (2026-11-20).
// Token sums per model come from message.usage, once per message.id (2026-11-29).
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { redact } = require('./redact');

const [projectsDir, outDir] = process.argv.slice(2);
if (!projectsDir || !outDir) {
  console.error('usage: node extract-history.js <projectsDir> <outDir>');
  process.exit(2);
}
fs.mkdirSync(path.join(outDir, 'prompts'), { recursive: true });

function listJsonl(dir) {
  const res = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) res.push(...listJsonl(p));
    else if (e.name.endsWith('.jsonl')) res.push(p);
  }
  return res;
}

function inc(obj, key, n = 1) { obj[key] = (obj[key] || 0) + n; }
const zeroTokens = () => ({ replies: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const seenReplies = new Map();
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return t.getUTCFullYear() + '-W' + String(Math.ceil(((t - y0) / 86400000 + 1) / 7)).padStart(2, '0');
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(b => b && b.type === 'text').map(b => b.text).join('\n');
}

const projects = {};
function proj(name) {
  return projects[name] || (projects[name] = {
    sessions: new Set(), subagentFiles: 0, first: null, last: null,
    userPrompts: 0, assistantTurns: 0, tools: {}, skills: {}, commands: {},
    agents: {}, agentModels: {}, bashHeads: {}, mcp: {}, weeks: {},
    sessionSpans: {}, prompts: [], interrupts: 0, compactions: 0, tokens: {},
  });
}

async function processFile(file) {
  const rel = path.relative(projectsDir, file);
  const parts = rel.split(path.sep);
  const project = parts[0];
  const isSub = parts.includes('subagents');
  const P = proj(project);
  if (isSub) P.subagentFiles++;
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    const ts = r.timestamp ? new Date(r.timestamp) : null;
    if (ts && !isNaN(ts)) {
      if (!P.first || ts < P.first) P.first = ts;
      if (!P.last || ts > P.last) P.last = ts;
      if (!isSub) inc(P.weeks, isoWeek(ts));
      if (r.sessionId && !isSub) {
        const sp = P.sessionSpans[r.sessionId] || (P.sessionSpans[r.sessionId] = [ts, ts]);
        if (ts < sp[0]) sp[0] = ts;
        if (ts > sp[1]) sp[1] = ts;
      }
    }
    if (r.sessionId && !isSub) P.sessions.add(r.sessionId);
    if (r.type === 'system' && r.subtype === 'compact_boundary') P.compactions++;
    const msg = r.message;
    if (!msg) continue;
    if (r.type === 'user' && !isSub && !r.isMeta) {
      const c = msg.content;
      const isToolResult = Array.isArray(c) && c.some(b => b && b.type === 'tool_result');
      if (isToolResult) continue;
      let t = textOf(c);
      if (!t) continue;
      const cmd = t.match(/<command-name>\s*\/?([^<\s]+)\s*<\/command-name>/);
      if (cmd) inc(P.commands, cmd[1]);
      if (/\[Request interrupted by user/.test(t)) { P.interrupts++; continue; }
      if (/^\s*<(local-command-stdout|local-command-caveat|system-reminder)/.test(t)) continue;
      if (/^This session is being continued from a previous conversation/.test(t)) continue;
      P.userPrompts++;
      t = t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
      const short = redact(t.replace(/\s+/g, ' ')).slice(0, 700);
      P.prompts.push(`[${ts ? ts.toISOString().slice(0, 16) : '?'}] [${(r.sessionId || '').slice(0, 8)}] ${short}`);
    } else if (r.type === 'assistant' && Array.isArray(msg.content)) {
      if (!isSub) P.assistantTurns++;
      const u = msg.usage;
      // One API reply is written as several records with the same id; older models wrote a growing
      // output_tokens, the last record final. Count the reply once, at its last record's numbers.
      if (u && msg.id) {
        const v = [u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0];
        let s = seenReplies.get(msg.id);
        if (!s) {
          s = { t: P.tokens[(isSub ? 'subagent ' : '') + (msg.model || '?')] ||= zeroTokens(), v: [0, 0, 0, 0] };
          s.t.replies++;
          seenReplies.set(msg.id, s);
        }
        s.t.input += v[0] - s.v[0];
        s.t.output += v[1] - s.v[1];
        s.t.cacheRead += v[2] - s.v[2];
        s.t.cacheWrite += v[3] - s.v[3];
        s.v = v;
      }
      for (const b of msg.content) {
        if (!b || b.type !== 'tool_use') continue;
        inc(P.tools, b.name);
        const inp = b.input || {};
        if (b.name === 'Skill' && inp.skill) inc(P.skills, inp.skill);
        if ((b.name === 'Agent' || b.name === 'Task')) {
          inc(P.agents, inp.subagent_type || '(default)');
          inc(P.agentModels, inp.model || '(inherit)');
        }
        if (b.name.startsWith('mcp__')) inc(P.mcp, b.name.split('__').slice(0, 2).join('__'));
        if ((b.name === 'Bash' || b.name === 'PowerShell') && typeof inp.command === 'string') {
          // redacted before the cleanup: without its "=" a KEY=value no longer looks like a secret
          const command = redact(inp.command.trim().replace(/^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, ''));
          const head = command.split(/\s+/).slice(0, 2).join(' ').replace(/[^\w ./:[\]-]/g, '').slice(0, 40);
          inc(P.bashHeads, head);
        }
      }
    }
  }
}

function top(obj, n) {
  return Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);
}

(async () => {
  const files = listJsonl(projectsDir);
  for (const f of files) {
    try { await processFile(f); } catch (e) { console.error('fail', f, e.message); }
  }
  const summary = {};
  const global = { tools: {}, skills: {}, commands: {}, agents: {}, agentModels: {}, bashHeads: {}, mcp: {}, weeks: {}, tokens: {} };
  let md = '# Usage summary\n\n';
  const rows = [];
  for (const [name, P] of Object.entries(projects)) {
    const spans = Object.values(P.sessionSpans).map(([a, b]) => (b - a) / 3600000);
    spans.sort((a, b) => a - b);
    const s = {
      sessions: P.sessions.size, subagentFiles: P.subagentFiles,
      first: P.first && P.first.toISOString().slice(0, 10), last: P.last && P.last.toISOString().slice(0, 10),
      userPrompts: P.userPrompts, assistantTurns: P.assistantTurns, interrupts: P.interrupts, compactions: P.compactions,
      sessionHoursMedian: spans.length ? +spans[Math.floor(spans.length / 2)].toFixed(1) : 0,
      sessionHoursMax: spans.length ? +spans[spans.length - 1].toFixed(1) : 0,
      tools: top(P.tools, 25), skills: top(P.skills, 40), commands: top(P.commands, 40),
      agents: top(P.agents, 20), agentModels: top(P.agentModels, 10), mcp: top(P.mcp, 20), bashHeads: top(P.bashHeads, 30),
      weeks: P.weeks, tokens: P.tokens,
    };
    summary[name] = s;
    for (const k of ['tools', 'skills', 'commands', 'agents', 'agentModels', 'bashHeads', 'mcp', 'weeks']) {
      for (const [kk, v] of Object.entries(P[k])) inc(global[k], kk, v);
    }
    for (const [m, t] of Object.entries(P.tokens)) {
      const g = global.tokens[m] ||= zeroTokens();
      for (const k in t) g[k] += t[k];
    }
    if (P.prompts.length) fs.writeFileSync(path.join(outDir, 'prompts', name + '.txt'), P.prompts.join('\n') + '\n');
    rows.push([name, s]);
  }
  rows.sort((a, b) => b[1].userPrompts - a[1].userPrompts);
  md += '| project | sessions | prompts | first | last | median h | max h | compactions | interrupts |\n|---|---|---|---|---|---|---|---|---|\n';
  for (const [n, s] of rows) md += `| ${n} | ${s.sessions} | ${s.userPrompts} | ${s.first} | ${s.last} | ${s.sessionHoursMedian} | ${s.sessionHoursMax} | ${s.compactions} | ${s.interrupts} |\n`;
  for (const k of ['tools', 'skills', 'commands', 'agents', 'agentModels', 'mcp', 'bashHeads']) {
    md += `\n## Global ${k}\n\n` + top(global[k], 50).map(([a, b]) => `- ${a}: ${b}`).join('\n') + '\n';
  }
  md += '\n## Transcript records per ISO week (all projects, all record types)\n\n' + Object.entries(global.weeks).sort().map(([a, b]) => `- ${a}: ${b}`).join('\n') + '\n';
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ projects: summary, global }, null, 1));
  // Added after redact(): its phone pattern hides 10-digit sums, and these numbers are computed, not typed text.
  let tokenMd = '\n## Tokens per model (each API reply counted once; "subagent" = subagent transcripts)\n\n| model | replies | input | output | cache read | cache write |\n|---|---|---|---|---|---|\n';
  for (const [m, t] of Object.entries(global.tokens).sort((a, b) => b[1].cacheRead - a[1].cacheRead)) tokenMd += `| ${m} | ${t.replies} | ${t.input} | ${t.output} | ${t.cacheRead} | ${t.cacheWrite} |\n`;
  fs.writeFileSync(path.join(outDir, 'summary.md'), redact(md) + tokenMd);
  console.log('files', files.length, 'projects', Object.keys(projects).length);
})();
