// PreToolUse hook (all tools), every project. When the user writes Romanian:
// - this tool call's description is checked at once (it is in the hook's input);
// - every progress line the assistant wrote (text, and thinking shown as "updates" or in another script) is checked
//   in the first call after it reaches the transcript, and a drifted line denies that call once.
// Why delayed: Claude Code writes the text and the tool_use into the transcript AFTER the PreToolUse hook has run,
// so a check of "the text before this call" almost never sees it. The line is caught one call late: the user sees
// it, and the next call is refused until the model says in Romanian that it drifted.
// Per session, state/lang-gate-<session>.json keeps the byte offset read so far (only the new tail of the transcript is
// parsed) and the last 5 messages the user typed. state/lang-gate-counter.json counts calls, lines checked and denials
// (a few numbers, no text) so a quiet hook can be told from a blind one. Word lists: lang-drift.js.
'use strict';
const fs = require('fs');
const path = require('path');
const { readInput } = require('./lib-state');
const { RO_USER, NOT_TYPED, drift, readTranscript } = require('./lang-drift');

// LANG_GATE_STATE_DIR: the tests' own folder, so they never touch the real counter or session state.
// The counter is read and written by every call, so calls made at the same moment can lose a count: a rough gauge.
const STATE_DIR = process.env.LANG_GATE_STATE_DIR || path.join(__dirname, 'state');
const COUNTER = path.join(STATE_DIR, 'lang-gate-counter.json');
// Polling for the current call's tool_use before deciding is off: the harness writes the transcript only after the
// hook returns, so a wait would only add time to every call. Kept for a new probe (list a session id to try it).
const POLL_MS = 0;
const PROBE_MS = 1000;
const PROBE_SESSIONS = [];

function readJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJson(file, value) {
    try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); } catch (e) { /* never blocks */ }
}

/** Complete JSONL lines after `offset`: { entries, end } (end = offset after the last complete line). */
function readFrom(file, offset) {
    let fd;
    try {
        fd = fs.openSync(file, 'r');
        const size = fs.fstatSync(fd).size;
        if (size < offset) return { entries: [], end: size, shrunk: true };
        const len = size - offset;
        if (len <= 0) return { entries: [], end: offset };
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, offset);
        const last = buf.lastIndexOf(10);
        if (last < 0) return { entries: [], end: offset };
        const entries = buf.subarray(0, last + 1).toString('utf8').split('\n').filter(Boolean)
            .map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
        return { entries, end: offset + last + 1 };
    } catch (e) {
        return { entries: [], end: offset };
    } finally {
        if (fd !== undefined) try { fs.closeSync(fd); } catch (e) { /* ignore */ }
    }
}

/** The text of a message the user typed, or null (tool results, command echoes, reminders). */
function typedText(o) {
    if (!o || o.type !== 'user' || o.isMeta || o.isSidechain) return null;
    const c = o.message && o.message.content;
    let t = null;
    if (typeof c === 'string') t = c;
    else if (Array.isArray(c) && !c.some(b => b.type === 'tool_result')) t = c.filter(b => b.type === 'text').map(b => b.text).join('\n');
    if (t === null || /^\s*<(command-|local-command|system-reminder)/.test(t)) return null;
    return t.replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' ');
}

/** What the user saw of an assistant entry: { text, other } (other = thinking shown but not as "updates"). */
function visible(o) {
    const c = o && o.message && o.message.content;
    if (!o || o.type !== 'assistant' || o.isSidechain || !Array.isArray(c)) return null;
    const updates = o.thinkingDisplay === 'updates';
    const text = c.filter(b => b.type === 'text' || (updates && b.type === 'thinking' && b.thinking))
        .map(b => b.type === 'text' ? b.text : String(b.thinking)).join('\n');
    const other = updates ? [] : c.filter(b => b.type === 'thinking' && b.thinking).map(b => String(b.thinking));
    return { text, other };
}

/**
 * Check the new entries. Lines written before the last typed user message in them are the previous turn's reply,
 * which stop-check.js already judged: they are skipped. Returns { drifted: [{lang, line}], checked, recent, sawToolUse }.
 */
function check(entries, recent, toolUseId) {
    let lastTyped = -1;
    entries.forEach((o, i) => {
        const t = typedText(o);
        // a "!" command starts a turn, but says nothing about the user's language
        if (t !== null) { lastTyped = i; if (!NOT_TYPED.test(t)) recent = [...recent, t].slice(-5); }
    });
    const romanian = recent.some(t => RO_USER.test(t));
    const drifted = [];
    let checked = 0;
    let sawToolUse = false;
    entries.forEach((o, i) => {
        const c = o.message && o.message.content;
        if (o.type === 'assistant' && Array.isArray(c) && c.some(b => b.type === 'tool_use' && b.id === toolUseId)) sawToolUse = true;
        if (i < lastTyped || !romanian) return;
        const v = visible(o);
        if (!v || (!v.text.trim() && !v.other.length)) return;
        checked++;
        const lang = drift(v.text) || v.other.map(drift).find(l => l && l !== 'English');
        if (lang) drifted.push({ lang, line: (drift(v.text) ? v.text : v.other.find(t => drift(t))).trim() });
    });
    return { drifted, checked, recent, romanian, sawToolUse };
}

function quoteStart(line) {
    const one = line.replace(/\s+/g, ' ').trim();
    return one.length > 80 ? one.slice(0, 80) + '…' : one;
}

function main() {
    const input = readInput();
    // A subagent's call (agent_id is set only there) gets the MAIN session's transcript_path; its own text reaches the
    // user only through the main session's report, which this hook and stop-check.js check.
    if (input.agent_id) return;
    const ti = input.tool_input || {};
    const transcript = String(input.transcript_path || '');
    const session = String(input.session_id || 'unknown').replace(/[^\w-]/g, '');
    const stateFile = path.join(STATE_DIR, `lang-gate-${session}.json`);
    const counter = readJson(COUNTER, { since: new Date().toISOString() });
    const bump = (k, n = 1) => { counter[k] = (counter[k] || 0) + n; };
    bump('calls');

    let state = readJson(stateFile, null);
    if (!state) {
        // first call of this session: start at the current end, judge nothing written before
        const all = readTranscript(transcript);
        const recent = all.map(typedText).filter(t => t !== null && !NOT_TYPED.test(t)).slice(-5);
        let size = 0;
        try { size = fs.statSync(transcript).size; } catch (e) { /* no transcript */ }
        state = { offset: size, recent };
    }

    let { entries, end, shrunk } = readFrom(transcript, state.offset);
    if (shrunk) { bump('shrunk'); entries = []; }
    let result = check(entries, state.recent || [], input.tool_use_id);
    state = { offset: end, recent: result.recent };

    // wait for this call's own tool_use to reach the file, so its line can be checked before the call (off by default)
    const pollMs = PROBE_SESSIONS.includes(session) ? PROBE_MS : POLL_MS;
    if (result.sawToolUse) bump('toolUseSeenAtCall');
    else if (pollMs > 0) {
        const t0 = Date.now();
        const cell = new Int32Array(new SharedArrayBuffer(4));
        while (!result.sawToolUse && Date.now() - t0 < pollMs) {
            Atomics.wait(cell, 0, 0, 50);
            const more = readFrom(transcript, state.offset);
            if (!more.entries.length) continue;
            const r = check(more.entries, state.recent, input.tool_use_id);
            result = { ...r, drifted: [...result.drifted, ...r.drifted], checked: result.checked + r.checked };
            state = { offset: more.end, recent: r.recent };
        }
        bump(result.sawToolUse ? 'pollFound' : 'pollMissed');
        if (result.sawToolUse) bump('pollFoundMs', Date.now() - t0);
    }

    writeJson(stateFile, state);
    bump('linesChecked', result.checked);

    const description = String(ti.description || '');
    const descLang = result.romanian ? drift(description) : null;
    let reason = null;
    if (descLang) {
        bump('deniedDescription');
        reason = `lang-gate: the user writes Romanian, but this tool call's description is in ${descLang}. Write it again in Romanian, then repeat the call.`;
    } else if (result.drifted.length) {
        bump('deniedLine');
        const d = result.drifted[0];
        reason = `lang-gate: the user writes Romanian, but a line you wrote is in ${d.lang} and the user already saw it: „${quoteStart(d.line)}”. Tell the user in one Romanian line that it came out in ${d.lang} (no quote of it needed), write every further line in Romanian, then repeat the call.`;
    }
    writeJson(COUNTER, counter);
    if (reason) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }) + '\n');
}

if (require.main === module) {
    try { main(); } catch (e) { /* a broken hook never blocks a call */ }
    process.exit(0);
}

module.exports = { readFrom, typedText, visible, check };
