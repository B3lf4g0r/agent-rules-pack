// PreToolUse hook (Read): a whole text file over MAX_LINES would stay in the main session's context and be sent again
// with every later call. Refuse it there and name the two ways that keep it out: the haiku-worker agent, or a range.
// Hooks also run inside subagents; those calls carry agent_id and pass, or the agent could not read the file either.
const fs = require('fs'), path = require('path');
const MAX_LINES = 1000;

let raw = '';
process.stdin.on('data', d => { raw += d; }).on('end', () => {
  let input; try { input = JSON.parse(raw); } catch { return; }
  const t = input.tool_input || {};
  if (input.agent_id || !t.file_path || t.offset || t.limit || t.pages) return;
  if (/\.(pdf|ipynb)$/i.test(t.file_path)) return; // Read shows these as pages and cells, not lines
  let data;
  try { data = fs.readFileSync(path.resolve(input.cwd || '.', t.file_path)); } catch { return; } // Read reports it
  if (data.includes(0)) return; // an image or another binary file
  let lines = data.length && data[data.length - 1] !== 10 ? 1 : 0;
  for (const b of data) if (b === 10) lines++;
  if (lines <= MAX_LINES) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: `${t.file_path} has ${lines} lines; a whole read over ${MAX_LINES} stays in this session's ` +
      'context. For an answer from the file, give the haiku-worker agent the absolute path and the question. For exact ' +
      'text (an edit, debugging), Grep for the place and Read it with offset and limit.',
  } }));
});
