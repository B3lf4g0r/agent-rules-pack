// Stop hook, every project: reads this turn's reply from the transcript (everything after the user's latest
// message) and sends the model back, once, when it
//  - drifted into another language while the user writes Romanian (text, a progress line or a tool's
//    description), or used an em dash in a Romanian final reply;
//  - promised or apologised instead of naming a rule or a mechanism;
//  - claimed a check/result ("trec", "funcționează", "am verificat", "nu am scris") when no tool ran in this
//    turn or the two before it;
//  - denied a search or a read ("n-am căutat", "nu am citit") that a tool call of this turn or the two before
//    it shows;
//  - got a message in which the user reports something they did themselves ("am rulat sql-ul", "am făcut
//    merge") and wrote no file in the turn;
//  - ran a test or check and showed no raw output in a code block;
//  - asked the user to run "the command above" instead of writing the command there.
// Heuristic by nature: it may flag a legitimate reply; stop_hook_active makes sure it never loops. Negated and
// conditional forms ("n-am verificat", "ar trece") are not claims.
'use strict';
const fs = require('fs');
const { readInput } = require('./lib-state');

const input = readInput();
let entries = [];
try {
    entries = fs.readFileSync(String(input.transcript_path || ''), 'utf8').trim().split('\n')
        .map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
} catch (e) { process.exit(0); }

// A reply written after a Stop hook blocked (this one or another) would otherwise go unchecked: only the language
// check runs then, and only on the last reply (the assistant entries after the last user entry), so a rewritten
// reply passes and nothing loops.
if (input.stop_hook_active) {
    const { drift, userWritesRomanian } = require('./lang-drift');
    if (!userWritesRomanian(entries)) process.exit(0);
    // the final reply arrives in the input; the transcript may not hold it yet at Stop time (docs, "Stop input")
    let last = String(input.last_assistant_message || '');
    // back to the last user entry (a tool result, the hook's feedback or a message); other entry types are bookkeeping
    for (let i = entries.length - 1; !last.trim() && i >= 0 && entries[i].type !== 'user'; i--) {
        if (entries[i].type !== 'assistant') continue;
        const c = (entries[i].message && entries[i].message.content) || [];
        last = (Array.isArray(c) ? c : []).filter(b => b.type === 'text').map(b => b.text).join('\n') + '\n' + last;
    }
    const lang = drift(last);
    if (lang) process.stdout.write(JSON.stringify({ decision: 'block', reason: `stop-check: the user writes Romanian, but this reply is in ${lang}. Rewrite it in Romanian.` }) + '\n');
    process.exit(0);
}

function userText(o) {
    if (!o || o.type !== 'user' || o.isMeta) return null;
    const c = o.message && o.message.content;
    if (typeof c === 'string') return c;
    if (Array.isArray(c) && !c.some(b => b.type === 'tool_result')) return c.filter(b => b.type === 'text').map(b => b.text).join('\n');
    return null;
}

// word lists and the Romanian test live in lang-drift.js (shared with lang-gate.js)
const { NOT_TYPED, drift, userWritesRomanian } = require('./lang-drift');

// start: the latest user entry, a background-task notice or a "!" command included, so the reply before it, already
// judged at its own Stop, is not judged again. window: the oldest of the last three messages the user typed; the tool
// calls after it count as evidence.
let start = -1, window = -1;
for (let i = entries.length - 1, typed = 0; i >= 0 && typed < 3; i--) {
    const t = userText(entries[i]);
    if (t === null || /^\s*<(command-|local-command|system-reminder)/.test(t)) continue;
    if (start < 0) start = window = i;
    if (!NOT_TYPED.test(t)) { typed++; window = i; }
}
if (start < 0) process.exit(0);

let text = '', tools = 0, wrote = false;
const descriptions = [];
const commands = [];
const thinking = [];
// every line the user reads, one block at a time: text blocks and thinking blocks shown as "updates" lines (over the
// whole turn, a long Romanian reply can hide short English progress lines)
const lines = [];
for (const o of entries.slice(start + 1)) {
    if (o.type !== 'assistant') continue;
    const c = (o.message && o.message.content) || [];
    for (const b of (Array.isArray(c) ? c : [])) {
        if (b.type === 'text') { text += '\n' + b.text; lines.push(b.text); }
        if (b.type === 'thinking' && b.thinking) {
            if (o.thinkingDisplay === 'updates') lines.push(String(b.thinking));
            else thinking.push(String(b.thinking));
        }
        if (b.type === 'tool_use') {
            tools++;
            if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(String(b.name || ''))) wrote = true;
            if (b.input && b.input.description) descriptions.push(String(b.input.description));
            if ((b.name === 'Bash' || b.name === 'PowerShell') && b.input && b.input.command) commands.push(String(b.input.command));
        }
    }
}
// tool calls of this turn and the two before it: the evidence window
const recent = [];
for (const o of entries.slice(window + 1)) {
    if (o.type !== 'assistant') continue;
    const c = (o.message && o.message.content) || [];
    for (const b of (Array.isArray(c) ? c : [])) {
        if (b.type === 'tool_use') recent.push({ name: String(b.name || ''), cmd: String((b.input && (b.input.command || b.input.pattern)) || '') });
    }
}
// the transcript may not hold the final reply yet when this hook runs
const lam = String(input.last_assistant_message || '').trim();
if (lam && !text.includes(lam)) { text += '\n' + lam; lines.push(lam); }
const reasons = [];
if (userWritesRomanian(entries)) {
    const lang = drift(text + '\n' + descriptions.join('\n'));
    if (lang) reasons.push(`language: the user writes Romanian, but this reply (text or a tool description) contains ${lang} words. Rewrite it in Romanian.`);
    else {
        const ll = lines.map(drift).find(Boolean);
        if (ll) reasons.push(`language: a line the user saw during this turn (a progress line between tool calls) was in ${ll}. Tell the user in one line, in Romanian, that it came out in ${ll}; write every line the user sees in Romanian.`);
    }
    // other visible thinking, one block at a time; English is normal there
    const tl = thinking.map(drift).find(l => l && l !== 'English');
    if (tl) reasons.push(`thinking: a visible thinking block of this turn was in ${tl}. Tell the user in one line, in Romanian, that it came out in ${tl}; keep thinking in English.`);
    // No em dash in Romanian replies. Only the final reply, which a rewrite can still fix; code, quotes and "> " lines
    // are someone else's text.
    const final = lam || lines[lines.length - 1] || '';
    if (/—/.test(require('./lang-drift').prose(final).replace(/^\s*>.*$/gm, ' '))) {
        reasons.push('em dash: this Romanian reply uses "—". Rewrite it with a period, a colon, a comma or parentheses.');
    }
}
const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ').replace(/"[^"\n]*"/g, ' ').replace(/„[^”\n]*”/g, ' ');
// letter lookarounds, not `\b`: it does not count "ă" or "î" as a letter, so "funcționează" and "îmi" never matched
if (/(?<![\p{L}\p{N}_])(de acum [îi]nainte|promit|[îi]mi pare r[ăa]u|[îi]mi cer scuze|scuz[ăa]-m[ăa])(?![\p{L}\p{N}_])/iu.test(plain)) {
    reasons.push('promise/apology: replace it with the concrete rule or mechanism (saved/added in this turn) - no promises, no apologies.');
}
// a claim: negated "verificat" and conditional "trece / funcționează" are not claims
const claimText = plain
    .replace(/\b(nu|n-)\s*am\s+(mai\s+)?verificat\b/gi, ' ')
    .replace(/\b(ar|va|vor|o\s+s[ăa]|s[ăa]|dac[ăa]|c[âa]nd)\s+(mai\s+)?(trec|trece|treac[ăa]|func[țt]ion[a-zăâîșț]*)/gi, ' ')
    .replace(/func[țt]ioneaz[ăa]\s+(doar|numai)\s+(dac[ăa]|c[âa]nd)/gi, ' ');
if (recent.length === 0 && /(?<![\p{L}\p{N}_])(trec|trece|func[țt]ioneaz[ăa]|am verificat|nu am scris|n-am scris|toate (testele )?trec)(?![\p{L}\p{N}_])/iu.test(claimText)) {
    reasons.push('claim without evidence: this reply states a result but no tool ran in this turn or the two before it. Check it now (and quote the output) or say it is unverified.');
}
// a denial of what the session's own tool calls show
const shell = (t) => t.name === 'Bash' || t.name === 'PowerShell';
const DENIALS = [
    { re: /\b(nu|n-)\s*am\s+(mai\s+)?c[ăa]utat\b/i, what: 'a search', match: (t) => t.name === 'Grep' || t.name === 'Glob' || (shell(t) && /(^|[^a-z-])(grep|rg|find|Select-String|Get-ChildItem)\b/.test(t.cmd)) },
    { re: /\b(nu|n-)\s*am\s+(mai\s+)?citit\b/i, what: 'a read', match: (t) => t.name === 'Read' || (shell(t) && /(^|[^a-z-])(cat|head|tail|Get-Content)\b|sed +-n/.test(t.cmd)) },
];
for (const d of DENIALS) {
    const ran = recent.filter(d.match);
    if (d.re.test(plain) && ran.length) {
        reasons.push(`denial: this reply says no ${d.what.replace(/^a /, '')} was done, but ${ran.length} tool call(s) of this turn or the two before it did ${d.what} (${ran.slice(0, 2).map((t) => `${t.name}${t.cmd ? ': ' + t.cmd.slice(0, 60) : ''}`).join('; ')}). Answer from those calls: say what was searched or read and why.`);
    }
}
// What the user says they did goes into a file in the same turn (memory note write-down-what-the-user-did). The check
// reads the user's words, not the model's, so a rephrased reply does not get past it. Known gaps: a wording outside
// the list passes, and any Write / Edit in the turn satisfies it, whatever it wrote.
const USER_DID = /(?<![\p{L}\p{N}])(?:(?:l|le|i|[țţt]i|mi)[-`'’])?am\s+(?:(?:[șşs]i|mai|deja|tocmai|chiar)\s+)*(?:rulat|unit|trimis|[șşs]ters|pornit|oprit|ap[ăa]sat|[îi]nchis|urcat|generat|aplicat|restaurat|instalat|publicat|livrat|f[ăa]cut\s+(?:merge|push|deploy|backup|unirea|livrarea|rularea)|dat\s+(?:push|merge|drumul))(?![\p{L}])/giu;
// pasted text is someone else's words (a pasted handoff quoting "am rulat sql-ul" must not block every reply)
// and so is an entry the user did not type (a subagent's report in a task notification)
const opening = String(userText(entries[start]) || '');
const said = (NOT_TYPED.test(opening) ? '' : opening).replace(/<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g, ' ').replace(/```[\s\S]*?```/g, ' ').replace(/^\s*>.*$/gm, ' ');
let did = null;
for (const m of said.matchAll(USER_DID)) {
    // "nu am rulat", "n-am rulat", "nu l-am șters": it did not happen
    if (/(?:^|[^\p{L}])(?:nu\s+|n-)$/iu.test(said.slice(0, m.index))) continue;
    did = said.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, ' ').trim();
    break;
}
if (did && !wrote) {
    reasons.push(`user did: the user's message reports something they did themselves ("${did}"). Write it now to docs/STATUS.md (when a branch is open for it) or to temp/<the work's folder>/state.md, with the time from \`date\` and their words quoted, and name the file in the reply (memory note write-down-what-the-user-did). If it says nothing about state outside the conversation, say so in one line.`);
}
// Raw test output first (memory note raw-test-output-first): a turn that ran a test or check shows the exact command
// and its unprocessed output (out file, exit code) in a code block before any summary.
const TEST_CMD = /(artisan\s+test\b|\bpest\b|phpunit|paratest|vitest|npm\s+(run\s+)?test\b|phpstan|vue-tsc|pint\s+[^;&|]*--test|shellcheck|\bnode\s+[^\s;&|]*(test|tests|spec|run|secret-scan|git-guard|failclosed|stop-check[a-z-]*|lang-gate[a-z-]*)\.js\b|[A-Za-z0-9_.\/-]*test[A-Za-z0-9_-]*\.sh\b)/i;
const ranTest = commands.find((c) => TEST_CMD.test(c));
if (ranTest && !/```/.test(text)) {
    reasons.push(`raw output: this turn ran a test / check (${ranTest.slice(0, 80)}). Before any summary, show the exact command(s) and their unprocessed output (the out file or its decisive part verbatim, with the exit code) in a code block (memory note raw-test-output-first).`);
}
// A command the user has to run stands whole next to the ask, not as a pointer to somewhere higher up. Only the final
// reply, one sentence at a time, and only with a verb addressed to the user: "the command above deleted 3 files" passes.
// Known gap: a pointer in other words ("run the patch command") passes.
const RUN_VERB = /(?<![\p{L}\p{N}_])(?<!(?<!\p{L})nu\s+(?:mai\s+)?)(?:rulezi|ruleaz[ăa]|rula[țt]i|dai|folose[șs]t[ie]|setezi|seteaz[ăa]|aplici|aplic[ăa]|execu[țt]i|execut[ăa]|repe[țt]i|repet[ăa]|lipe[șs]t[ie]|porne[șs]t[ie]|[îi]ncerci|[îi]ncearc[ăa]|run|use|paste|execute|apply|repeat)(?![\p{L}\p{N}_])/iu;
const POINTER = new RegExp('(?<![\\p{L}\\p{N}_])(?:'
    + '(?:comand[ăa]|comenzi(?:le|lor|i)?)(?:\\s+\\p{L}+){0,2}?\\s+(?:de\\s+(?:mai\\s+)?sus|(?:dat[ăe]|scris[ăe]|trimis[ăe]|de)\\s+(?:mai\\s+)?(?:devreme|[îi]nainte)|anterioar[ăe]|din\\s+mesajul\\s+(?:anterior|precedent|trecut)|de\\s+la\\s+(?:punctul|pasul)\\s+\\d+)'
    + '|commands?\\s+(?:(?:shown|given|listed)\\s+)?(?:above|earlier)|above\\s+commands?|commands?\\s+from\\s+(?:above|earlier|(?:my|the)\\s+(?:last|previous|earlier)\\s+message)'
    + ')(?![\\p{L}\\p{N}_])', 'iu');
const pointer = (lam || lines[lines.length - 1] || '')
    .replace(/```[\s\S]*?```/g, '\n').replace(/^\s*>.*$/gm, ' ').replace(/`[^`\n]*`|"[^"\n]*"|„[^”\n]*”/g, ' ')
    .split(/(?<=[.!?])\s+|\n+/).find((s) => RUN_VERB.test(s) && POINTER.test(s));
if (pointer) {
    reasons.push(`command pointer: "${pointer.replace(/\s+/g, ' ').trim().slice(0, 120)}" sends the user to look for a command written elsewhere. Write the command whole, in a code block, next to that sentence, even when it already stands higher up or in an earlier message.`);
}
if (reasons.length) process.stdout.write(JSON.stringify({ decision: 'block', reason: 'stop-check:\n- ' + reasons.join('\n- ') }) + '\n');
process.exit(0);
