#!/usr/bin/env node
'use strict';
// Brings an untrusted project into a work folder for a static review. Runs nothing from the project.
//
//   node intake.js <repo URL | local folder | archive> --out <folder> [--date YYYY-MM-DD]
//
//   <out>/<project>/<date>/         empty, for review.md
//   <out>/_work/<project>/<date>/   src/ (the copy to read), history.git (bare clone), intake.json
//
// A second run on the same day gets <date>-2. The source is only read: no git command runs inside it except
// `git clone --no-local`, which ignores the config and hooks of the repo it reads. Links are never followed.
// In src/ the agent instruction files are renamed to <name>.upstream and .env files are left out.
// Prints intake.json. Exit codes: 0 ready, 2 usage or failure, 3 archive refused.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const INSTRUCTIONS = /^(claude(\.local)?\.md|agents(\.override)?\.md|gemini\.md|copilot-instructions\.md|\.(cursor|windsurf|cline)rules|\.mcp\.json|\.(claude|cursor|windsurf|clinerules|gemini|codex|agents)|\.semgrepignore)$/i;
const ENV_FILE = /^\.env(\..+)?$/i;
const ENV_SAMPLE = /\.(example|testing|dist|sample)$/i;
const ARCHIVE = /\.(zip|tar|tgz|tbz2?|txz|tar\.(gz|bz2|xz))$/i;
const URL_FORM = /^(https:\/\/|ssh:\/\/|file:\/\/|[\w.-]+@[\w.-]+:)/;

const fwd = (p) => p.replace(/\\/g, '/');
class Stop extends Error { constructor(msg, code = 2) { super(msg); this.code = code; } }

function options(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' || argv[i] === '--date') o[argv[i].slice(2)] = argv[++i];
    else if (argv[i].startsWith('-') || o.source) throw new Stop(`unexpected argument ${argv[i]}`);
    else o.source = argv[i];
  }
  if (!o.source || !o.out) throw new Stop('usage: node intake.js <repo URL | folder | archive> --out <folder> [--date YYYY-MM-DD]');
  const d = new Date();
  o.date = o.date || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (!/^\d{4}-\d\d-\d\d$/.test(o.date)) throw new Stop(`bad date ${o.date}`);
  o.out = path.resolve(o.out);
  return o;
}

function git(args, cwd) {
  const env = { ...process.env, GIT_ALLOW_PROTOCOL: 'https:ssh:file', GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1' };
  const r = spawnSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: !r.error && r.status === 0, out: (r.stdout || '').trim(), err: r.error ? r.error.message : (r.stderr || '').trim() };
}

// The name the reports are filed under, and the source as the report may show it (no user or token).
function describe(source) {
  if (URL_FORM.test(source)) {
    const shown = source.replace(/^(\w+:\/\/)[^/]*@/, '$1').replace(/[?#].*$/, '');
    const name = shown.replace(/[/\\]+$/, '').split(/[/\\:]/).pop().replace(/\.git$/i, '');
    return { type: 'repo', shown: shown.startsWith('file:') ? name : shown, name }; // no local path in the report
  }
  const full = path.resolve(source);
  if (!fs.existsSync(full)) throw new Stop(`not found: ${source}`);
  if (fs.statSync(full).isDirectory()) return { type: 'folder', shown: path.basename(full), name: path.basename(full), full: fs.realpathSync(full) };
  if (!ARCHIVE.test(full)) throw new Stop('not a repo URL, a folder, or a .zip / .tar(.gz|.bz2|.xz) archive; ask for the project repacked as .zip');
  return { type: 'archive', shown: path.basename(full), name: path.basename(full).replace(ARCHIVE, ''), full };
}

// realpath of the longest part that exists, so a link or a drive-letter case cannot hide "inside the source"
function real(p) {
  return fs.existsSync(p) ? fs.realpathSync(p) : path.join(real(path.dirname(p)), path.basename(p));
}
function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function sha256(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest('hex');
}

function unpack(archive, dest, listing) {
  const probe = ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 8))'];
  const py = [['python3'], ['python'], ['py', '-3']].find(([c, ...a]) => spawnSync(c, [...a, ...probe]).status === 0);
  if (!py) throw new Stop('Python 3.8+ is needed to unpack an archive and was not found; a repo URL or an unpacked folder works without it');
  const r = spawnSync(py[0], [...py.slice(1), '-I', path.join(__dirname, 'unpack.py'), archive, dest, listing], { encoding: 'utf8', maxBuffer: 1 << 28 });
  let j;
  try { j = JSON.parse(r.stdout); } catch { throw new Stop(`unpack.py failed: ${(r.stderr || '').trim()}`); }
  if (j.refused) throw new Stop(`archive refused: ${j.refused}`, 3);
  if (!j.ok) throw new Stop(`archive not readable: ${j.error}`);
  return j;
}

// Copies regular files only. A dependency folder is noted, not copied (vendor/ only when it is Composer's).
function copyTree(from, to, info, keepVendor, rel = '') {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, e.name);
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (!rel && e.name.toLowerCase() === '.git') continue;
    if (e.isSymbolicLink()) info.skipped.push([r, 'link']);
    else if (e.isDirectory()) {
      const deps = e.name === 'node_modules' || (e.name === 'vendor' && fs.existsSync(path.join(src, 'autoload.php')));
      if (deps && !keepVendor) info.skipped.push([r, 'dependencies']);
      else copyTree(src, path.join(to, e.name), info, keepVendor, r);
    } else if (!e.isFile()) info.skipped.push([r, 'special file']);
    else if (ENV_FILE.test(e.name) && !ENV_SAMPLE.test(e.name)) info.envFiles.push(r);
    else fs.copyFileSync(src, path.join(to, e.name));
  }
}

function dropEnvFiles(dir, info, rel = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) dropEnvFiles(path.join(dir, e.name), info, r);
    else if (ENV_FILE.test(e.name) && !ENV_SAMPLE.test(e.name)) { info.envFiles.push(r); fs.unlinkSync(path.join(dir, e.name)); }
  }
}

function renameInstructions(dir, info, rel = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    let now = path.join(dir, e.name);
    if (INSTRUCTIONS.test(e.name)) {
      let to = `${now}.upstream`;
      while (fs.existsSync(to)) to += '.upstream';
      fs.renameSync(now, to);
      now = to;
      info.renamed.push(r);
    }
    if (e.isDirectory()) renameInstructions(now, info, r);
  }
}

function measure(dir, stats) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { measure(p, stats); continue; }
    stats.files++;
    stats.bytes += fs.statSync(p).size;
    const ext = path.extname(e.name).toLowerCase() || '(none)';
    stats.byExtension[ext] = (stats.byExtension[ext] || 0) + 1;
  }
}

// A bare clone: no working files, no hooks from the source, no submodules.
function cloneHistory(from, work, info) {
  const template = path.join(work, 'empty-template');
  const bare = path.join(work, 'history.git');
  fs.mkdirSync(template);
  const r = git(['clone', '--quiet', '--bare', '--no-local', `--template=${template}`, '--', from, bare], work);
  fs.rmdirSync(template);
  if (!r.ok) return r.err;
  const head = git(['--git-dir', bare, 'rev-parse', '--verify', 'HEAD'], work);
  if (!head.ok) return 'the repo has no commit on its default branch';
  info.history = fwd(bare);
  info.commit = head.out;
  info.commitDate = git(['--git-dir', bare, 'log', '-1', '--format=%cs'], work).out;
  info.commits = Number(git(['--git-dir', bare, 'rev-list', '--count', 'HEAD'], work).out);
  info.branch = git(['--git-dir', bare, 'symbolic-ref', '--short', 'HEAD'], work).out;
  return '';
}

function previousReport(dir, current) {
  if (!fs.existsSync(dir)) return null;
  const key = (n) => { const m = /^(\d{4}-\d\d-\d\d)(?:-(\d+))?$/.exec(n); return m && `${m[1]}-${(m[2] || '1').padStart(4, '0')}`; };
  const older = fs.readdirSync(dir).filter((n) => key(n) && key(n) < key(current) && fs.existsSync(path.join(dir, n, 'review.md')));
  older.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  return older.length ? fwd(path.join(dir, older.pop(), 'review.md')) : null;
}

function main() {
  const o = options(process.argv.slice(2));
  const s = describe(o.source);
  const project = s.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[._-]+|[.-]+$/g, '') || 'project';
  if (s.type === 'folder' && inside(real(o.out), s.full)) throw new Stop('--out is inside the project under review, which stays read-only; choose another folder');

  let run = o.date;
  const dirs = () => [path.join(o.out, project, run), path.join(o.out, '_work', project, run)];
  for (let n = 2; dirs().some((d) => fs.existsSync(d)); n++) run = `${o.date}-${n}`;
  const [reportDir, work] = dirs();
  const src = path.join(work, 'src');
  fs.mkdirSync(work, { recursive: true });

  const info = { project, type: s.type, source: s.shown, run, reportDir: fwd(reportDir), workDir: fwd(work), src: fwd(src),
    history: null, noHistoryReason: '', commit: null, envFiles: [], renamed: [], skipped: [] };
  try {
    if (s.type === 'repo') {
      const err = cloneHistory(o.source, work, info);
      if (err) throw new Stop(`clone failed: ${err.split(o.source).join(s.shown)}`);
      fs.mkdirSync(src);
      // core.symlinks=false writes a link as a small text file
      const r = git(['-c', 'core.symlinks=false', '--git-dir', info.history, '--work-tree', src, 'checkout', '--quiet', '--force', 'HEAD', '--', '.'], work);
      if (!r.ok) throw new Stop(`checkout failed: ${r.err}`);
      dropEnvFiles(src, info);
      info.submodules = fs.existsSync(path.join(src, '.gitmodules'));
    } else {
      let root = s.full;
      if (s.type === 'archive') {
        root = path.join(work, 'unpacked');
        info.archive = { sha256: sha256(s.full), bytes: fs.statSync(s.full).size };
        const u = unpack(s.full, root, path.join(work, 'archive-listing.txt'));
        info.archive.files = u.files;
        info.archive.unpackedBytes = u.bytes;
        info.skipped.push(...u.skipped);
        const top = fs.readdirSync(root);
        if (top.length === 1 && fs.statSync(path.join(root, top[0])).isDirectory()) root = path.join(root, top[0]);
      }
      copyTree(root, src, info, s.type === 'archive');
      const dotGit = fs.lstatSync(path.join(root, '.git'), { throwIfNoEntry: false });
      if (!dotGit) info.noHistoryReason = 'no .git in the source';
      // a .git file names a folder elsewhere on this machine; an archive must not choose one
      else if (s.type === 'archive' && !dotGit.isDirectory()) info.noHistoryReason = '.git in the archive is not a folder';
      else info.noHistoryReason = cloneHistory(root, work, info);
      if (info.history) {
        const g = (...a) => git(['--git-dir', info.history, '--work-tree', src, ...a], work);
        g('read-tree', 'HEAD');
        const lines = (r) => (r.out ? r.out.split('\n') : []);
        info.uncommitted = { changed: lines(g('diff', '--name-only', '--diff-filter=M')), untracked: lines(g('ls-files', '--others', '--exclude-standard')) };
      }
      if (s.type === 'archive') fs.rmSync(path.join(work, 'unpacked'), { recursive: true, force: true });
    }
    renameInstructions(src, info);
    info.stats = { files: 0, bytes: 0, byExtension: {} };
    measure(src, info.stats);
    info.previousReport = previousReport(path.join(o.out, project), run);
    fs.mkdirSync(reportDir, { recursive: true });
  } catch (e) {
    fs.rmSync(work, { recursive: true, force: true }); // only this run's own folder
    throw e;
  }
  const text = JSON.stringify(info, null, 2);
  fs.writeFileSync(path.join(work, 'intake.json'), `${text}\n`);
  console.log(text);
}

try { main(); } catch (e) {
  console.error(`intake: ${e instanceof Stop ? e.message : e.stack}`);
  process.exit(e.code === 3 ? 3 : 2);
}
