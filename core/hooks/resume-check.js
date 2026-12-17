// UserPromptSubmit hook: when a session is resumed after a long pause, tell the model to offer a handoff note and a
// new session before continuing (a long-idle session resumed with "ok" re-sends its whole large context). Also when
// the context passes CTX_LIMIT, so the "/compact at the end of a stage" line of CLAUDE.md ("Context and sessions")
// fires.
const fs = require('fs'), path = require('path'), os = require('os');
const GAP_HOURS = 4;
const CTX_LIMIT = 300000, CTX_STEP = 100000; // warn at 300k, again at each further 100k

function tailLines(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, len = Math.min(bytes, size);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    return len < size ? lines.slice(1) : lines; // drop a cut first line only
  } finally { fs.closeSync(fd); }
}

let raw = '';
process.stdin.on('data', d => { raw += d; }).on('end', () => {
  let input; try { input = JSON.parse(raw); } catch { return; }
  const sid = String(input.session_id || '').replace(/[^\w-]/g, '');
  if (!sid) return;
  const now = Date.now();
  const dir = path.join(os.homedir(), '.claude', 'hooks', 'state');
  const stateFile = path.join(dir, 'last-prompt-' + sid + '.txt');
  const ctxFile = path.join(dir, 'ctx-warned-' + sid + '.txt');

  let last = 0, ctx = 0, warned = 0;
  try { last = Number(fs.readFileSync(stateFile, 'utf8')) || 0; } catch {}
  try { warned = Number(fs.readFileSync(ctxFile, 'utf8')) || 0; } catch {}
  try {
    // Last activity (fallback when no state yet) and current context size.
    for (const line of tailLines(input.transcript_path, 512 * 1024).reverse()) {
      if (!line.trim()) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (e.type === 'system' && e.subtype === 'compact_boundary') break; // older usage is pre-compaction
      const ts = Date.parse(e.timestamp || '');
      if (!last && ts && ts < now - 60000) last = ts;
      const u = e.message && e.message.usage;
      if (!ctx && u) ctx = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      if (last && ctx) break;
    }
  } catch {}
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(stateFile, String(now)); } catch {}

  const hours = last ? (now - last) / 3600000 : 0;
  // Below the limit (a /compact brought it down) the next crossing warns again.
  const ctxDue = ctx >= CTX_LIMIT && ctx >= warned + CTX_STEP;
  if (ctxDue || (warned && ctx < CTX_LIMIT)) try { fs.writeFileSync(ctxFile, String(ctxDue ? ctx : 0)); } catch {}
  let msg;
  if (hours >= GAP_HOURS) {
    msg = `This session is resumed after ${hours.toFixed(1)} h` +
      (ctx ? ` with about ${Math.round(ctx / 1000)}k tokens of context` : '') +
      `. Before starting work, offer the user in one line, in their language: a handoff note in the project's temp/ folder and a new session (or /compact if the next step builds on this one). Wait for the choice. If the message is only a question, answer it and add the offer.`;
  } else if (ctxDue) {
    msg = `The context is now about ${Math.round(ctx / 1000)}k tokens, and every reply sends all of it again. ` +
      `At the end of this reply, add one line in the user's language: /compact if the next step builds on this work, ` +
      `or a new session if it does not. If a stage is still in progress, add the line when that stage is finished. Do not stop approved work to ask.`;
  }
  if (msg) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: msg } }));
});
