// Tool-call durations from the session transcripts (~/.claude/projects/**/*.jsonl), no hook needed.
// Duration = tool_result timestamp - tool_use timestamp, so it includes the auto-mode check and any permission
// prompt wait, not only the run itself. The transcript format is Claude Code's own and may change between versions;
// a line it cannot read is skipped. Claude Code deletes transcripts after `cleanupPeriodDays` (default 30).
// Usage: node optional/perf/tool-times.js [--days 7] [--file <one transcript.jsonl>] [--self-test]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };

function quantile(sorted, q) {
    if (!sorted.length) return 0;
    return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}

function listTranscripts(dir, since) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...listTranscripts(p, since));
        else if (e.name.endsWith('.jsonl') && fs.statSync(p).mtimeMs >= since) out.push(p);
    }
    return out;
}

async function readCalls(file, calls) {
    const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
        let e;
        try { e = JSON.parse(line); } catch (err) { continue; }
        const content = e.message && e.message.content;
        if (!e.timestamp || !Array.isArray(content)) continue;
        const t = Date.parse(e.timestamp);
        for (const b of content) {
            if (b.type === 'tool_use' && b.id && !calls.has(b.id)) calls.set(b.id, { tool: b.name, start: t, file });
            else if (b.type === 'tool_result' && calls.has(b.tool_use_id) && calls.get(b.tool_use_id).end === undefined) {
                calls.get(b.tool_use_id).end = t;
            }
        }
    }
}

function summarize(calls) {
    const byTool = new Map();
    const done = [];
    for (const c of calls.values()) {
        if (c.end === undefined || c.end < c.start) continue;
        c.sec = (c.end - c.start) / 1000;
        done.push(c);
        if (!byTool.has(c.tool)) byTool.set(c.tool, []);
        byTool.get(c.tool).push(c.sec);
    }
    const rows = [...byTool].map(([tool, s]) => {
        s.sort((a, b) => a - b);
        return { tool, n: s.length, total: s.reduce((a, b) => a + b, 0), median: quantile(s, 0.5), p95: quantile(s, 0.95), max: s[s.length - 1] };
    }).sort((a, b) => b.total - a.total);
    return { rows, slowest: done.sort((a, b) => b.sec - a.sec).slice(0, 10), unmatched: calls.size - done.length };
}

function print({ rows, slowest, unmatched }, root) {
    const f = n => n.toFixed(1).padStart(8);
    const w = Math.max(4, ...rows.map(r => r.tool.length)) + 2;
    console.log('tool'.padEnd(w) + 'calls'.padStart(7) + 'total s'.padStart(10) + 'median'.padStart(8) + 'p95'.padStart(8) + 'max'.padStart(8));
    for (const r of rows) console.log(r.tool.padEnd(w) + String(r.n).padStart(7) + r.total.toFixed(0).padStart(10) + f(r.median) + f(r.p95) + f(r.max));
    console.log(`\nunmatched tool calls (no result, e.g. interrupted): ${unmatched}\n\nslowest 10:`);
    for (const c of slowest) {
        console.log(`${c.sec.toFixed(1).padStart(8)} s  ${c.tool.padEnd(20)} ${new Date(c.start).toISOString()}  ${path.relative(root, c.file)}`);
    }
}

async function main() {
    if (process.argv.includes('--self-test')) {
        const assert = require('assert');
        assert.strictEqual(quantile([1, 2, 3, 4], 0.5), 2);
        assert.strictEqual(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95), 10);
        const calls = new Map([['a', { tool: 'Bash', start: 0, end: 2000 }], ['b', { tool: 'Bash', start: 0, end: 4000 }], ['c', { tool: 'Read', start: 0 }]]);
        const s = summarize(calls);
        assert.deepStrictEqual([s.rows[0].n, s.rows[0].total, s.unmatched, s.slowest[0].sec], [2, 6, 1, 4]);
        console.log('self-test ok');
        return;
    }
    const root = path.join(os.homedir(), '.claude', 'projects');
    const days = Number(arg('--days', 7));
    const since = Date.now() - days * 86400000;
    const files = arg('--file') ? [arg('--file')] : listTranscripts(root, since);
    const calls = new Map();
    for (const file of files) await readCalls(file, calls);
    // A long session's file is recent but holds older calls too: keep only calls started inside the window.
    if (!arg('--file')) for (const [id, c] of calls) if (c.start < since) calls.delete(id);
    console.log(`${files.length} transcripts, ${arg('--file') ? 'one file' : `last ${days} days`}\n`);
    print(summarize(calls), root);
}

main().catch(e => { console.error(e); process.exit(1); });
