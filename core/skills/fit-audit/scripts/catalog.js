// Builds catalog.md: one row per skill folder (<dir>/<name>/SKILL.md), with its frontmatter description.
// Usage: node catalog.js <folder holding the skill folders> <out file>
// Exit 1 when no skill folder is found: the repo has another shape, write catalog.md by hand.
const fs = require('fs');
const path = require('path');
const [root, out] = process.argv.slice(2);
if (!root || !out) { console.error('usage: node catalog.js <skills dir> <out file>'); process.exit(2); }
const rows = [];
for (const dir of fs.readdirSync(root).sort()) {
  const f = path.join(root, dir, 'SKILL.md');
  if (!fs.existsSync(f)) continue;
  // merge.js reads ids as [\w.-]+; any other name would be skipped there silently
  if (!/^[\w.-]+$/.test(dir)) { console.error(`bad id "${dir}": rename it in catalog.md by hand`); process.exitCode = 1; }
  const fm = (fs.readFileSync(f, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
  // description may be a single line or a YAML block scalar (| or >)
  const m = fm.match(/^description:\s*(?:[|>][-+]?\s*\r?\n((?:[ \t]+.*\r?\n?)+)|(.*))/m);
  const desc = m ? (m[1] || m[2] || '').replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '') : '(no description)';
  rows.push(`| ${rows.length + 1} | ${dir} | ${desc.replace(/\|/g, '/').slice(0, 400)} |`);
}
fs.writeFileSync(out, `# Skills in ${path.basename(path.resolve(root))} (${rows.length})\n\n| # | Skill | Description |\n|---|---|---|\n${rows.join('\n')}\n`);
console.log(`skills ${rows.length}`);
if (rows.length === 0) process.exit(1);
