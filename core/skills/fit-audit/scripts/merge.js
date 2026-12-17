// Merges the "## Scores" tables of findings/*.md into ranking.md.
// Score = mean fit x mean benefit across slices (formula of the 2026-11-27 arbitrage audit).
// Catalog rows: `| <n> | <id> | <description> |`; the id column's header names the unit (Skill, Rule, ...).
// Findings rows: `| <n> | <id> | <fit> | <benefit> | <already has> | <evidence> |`, fit and benefit integers 0-5.
// Usage: node merge.js <findings dir> <catalog.md> <out file>
// Exit 1 when there are no findings, no catalog rows, or any merge problem (listed in the out file too).
const fs = require('fs');
const path = require('path');
const [dir, catalog, out] = process.argv.slice(2);
if (!dir || !catalog || !out) { console.error('usage: node merge.js <findings dir> <catalog.md> <out file>'); process.exit(2); }

const cat = fs.readFileSync(catalog, 'utf8');
const ids = [...cat.matchAll(/^\| \d+ \| ([\w.-]+) \|/gm)].map(m => m[1]);
const unit = (cat.match(/^\| # \| ([^|]+?) \|/m) || [])[1] || 'Item';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort();
const data = {}; // id -> [{slice, fit, ben, has}]
const problems = [];

for (const f of files) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  const sec = text.split(/^## Scores\s*$/m)[1];
  if (!sec) { problems.push(`${f}: no "## Scores" section`); continue; }
  const body = sec.split(/^## /m)[0];
  const seen = new Set();
  for (const line of body.split(/\r?\n/)) {
    const c = line.split('|').map(s => s.trim());
    // ['', '#', id, fit, benefit, has, evidence, '']
    if (c.length < 7 || !/^\d+$/.test(c[1])) continue;
    const id = c[2].replace(/[`/*]/g, '');
    const fit = Number(c[3]), ben = Number(c[4]);
    if (!ids.includes(id) || !/^[0-5]$/.test(c[3]) || !/^[0-5]$/.test(c[4])) { problems.push(`${f}: bad row "${line.slice(0, 80)}"`); continue; }
    if (seen.has(id)) { problems.push(`${f}: duplicate ${id}`); continue; }
    seen.add(id);
    (data[id] ||= []).push({ slice: f.replace('.md', ''), fit, ben, has: c[5] });
  }
  for (const s of ids) if (!seen.has(s)) problems.push(`${f}: missing ${s}`);
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const rows = ids.map(s => {
  const r = data[s] || [];
  const fit = r.length ? mean(r.map(x => x.fit)) : 0;
  const ben = r.length ? mean(r.map(x => x.ben)) : 0;
  return { s, fit, ben, score: fit * ben, per: r.map(x => `${x.fit}/${x.ben}`).join(' · '), has: [...new Set(r.map(x => x.has).filter(h => h && h.toLowerCase() !== 'no'))].join('; ') };
}).sort((a, b) => b.score - a.score || b.fit - a.fit);

const f2 = n => n.toFixed(2).replace(/\.?0+$/, '');
const lines = rows.map((r, i) => `| ${i + 1} | ${r.s} | ${f2(r.fit)} | ${f2(r.ben)} | ${f2(r.score)} | ${r.per} | ${r.has || '—'} |`);
fs.writeFileSync(out, `Slices (fit/benefit order): ${files.map(f => f.replace('.md', '')).join(' · ')}\n\n| # | ${unit} | Fit | Benefit | Score | Per slice | Already has |\n|---|---|---|---|---|---|---|\n${lines.join('\n')}\n` + (problems.length ? `\n## Merge problems\n${problems.map(p => '- ' + p).join('\n')}\n` : ''));
console.log(`slices ${files.length} ${unit.toLowerCase()} rows ${ids.length} problems ${problems.length}`);
problems.forEach(p => console.log(p));
if (files.length === 0 || ids.length === 0 || problems.length) process.exit(1);
