# Claude Code rules pack

A set of working rules, hooks and helpers for Claude Code. The rules tell the agent how to work (propose then wait,
verify before claiming, smallest change, PR-only to main); the hooks enforce the parts a script can check.

Everything here is plain text you can read before installing. Nothing phones home.

## Requirements

| Tool | Needed for | Without it |
|---|---|---|
| Claude Code 2.1.295+ | `memory-guard` blocking a call when the hook itself fails (`onFailure`) | a hook that crashes or times out lets the call through |
| Node.js 18+ | `install.js`, every `.js` hook, the tests | nothing works |
| bash (Git Bash on Windows) | `memory-guard.sh`, `ask-risky.sh`, `seed-project-memory.sh`, the git hooks | those hooks fail; `memory-guard` then blocks (fail-closed) |
| PHP 8+ | `decision-lookup.php`, `branch-guard.php` | the installer leaves those hooks out |
| gitleaks | the secret scan in `pre-commit` | a built-in pattern list is used |
| shellcheck | `post-edit.js` (lints a `.sh` file the moment it is written) | silent |
| `gh` CLI | opening pull requests | the agent hands you the command |
| Python 3.8+ | `/project-review` on an archive | repo URLs and folders still work |
| semgrep, Composer, npm | extra scanners of `/project-review` | the report lists them as "not run" |

Tested on Windows (Git Bash). Linux should behave the same; macOS ships bash 3.2 and BSD grep, so run the tests there
before relying on the guards.

## Install

```
node install.js --dry-run      # shows what would change
node install.js                # installs into ~/.claude
node install.js --with-wsl     # also the optional WSL helpers
```

The installer:

- copies `core/` into `~/.claude` (`CLAUDE.md`, `memory-templates/`, `hooks/`, `git-hooks/`, `agents/`, `commands/`,
  `skills/`, `ops/`);
- asks before replacing any file that exists and differs, and keeps a `.bak-<time>` copy of what it replaces;
- keeps your own `CLAUDE.md` if you say no, and puts the pack's next to it as `CLAUDE.pack.md` (add the line
  `@CLAUDE.pack.md` to your `CLAUDE.md` to load it);
- merges the hooks of `settings-hooks.json` into `~/.claude/settings.json`: a hook whose script
  (`hooks/<file>`) already runs for the same event and matcher is skipped, however you wrote its command, and your
  own arguments stay (`kept yours: ...`); it asks before changing a `timeout` or `onFailure` of yours that differs
  from the pack's; the old file is kept as `settings.json.bak-<time>`; it stops if your
  `settings.json` is not valid JSON;
- asks before setting git's global `core.hooksPath` to `~/.claude/git-hooks` (this replaces any value you have, and
  per-repo `.git/hooks` no longer run by themselves; see "Git hooks" below for which ones the pack still calls).

Options: `--target <dir>` (another folder; for testing only, the hooks read their rules from `~/.claude/hooks`),
`--no-settings`, `--no-git`. Restart Claude Code afterwards.

A custom `CLAUDE_CONFIG_DIR` is not supported: several hooks look in `~/.claude` (only `ops/recall.js` reads the
variable).

## What is in it

### Rules (`core/CLAUDE.md`, `core/memory-templates/`)

`CLAUDE.md` is the global instruction file: binding rules, how to work, files and shell, subagents, version control,
remote environments, testing, approvals, communication.

`memory-templates/` holds one rule per file. The `seed-project-memory.sh` hook copies each one into every project's
memory at session start and overwrites a copy that differs, so edit the template, never a project's copy.
`index-lines.txt` gives each note its line in the project's `MEMORY.md`.

Turn a note off: delete it from `~/.claude/memory-templates/` and its line from `index-lines.txt` (and from the
projects' memory folders, where it was already copied).

### Claude Code hooks (`core/hooks/`)

| Hook | Event | What it does |
|---|---|---|
| `memory-guard.sh` + `memory-guard.rules` | PreToolUse (Bash, PowerShell) | checks each command (and the `.sh` scripts it runs) against the rules: `deny` blocks with the reason, `ask` makes you confirm |
| `memory-guard.sh` + `memory-guard-tools.rules` | PreToolUse (Edit, Write, Skill) | the same for file edits and skill calls (for example: no edits to `settings.json` or the guards themselves) |
| `ask-risky.sh` | PreToolUse (Bash, PowerShell) | asks before stopping services, touching containers, root in WSL |
| `lang-gate.js` + `lang-drift.js` | PreToolUse (all) | when you write in Romanian, refuses a progress line or tool description that drifted into another language |
| `stop-check.js` | Stop | sends the reply back once when it drifted language, promised instead of naming a rule, claimed a result with no tool run, hid raw test output, or ignored something you said you did |
| `decision-lookup.php` | UserPromptSubmit, Stop | puts recorded decisions matching your prompt in front of the model; holds back a question that a recorded decision already answers |
| `resume-check.js` | UserPromptSubmit | after a long pause or a very large context, suggests a handoff and a new session |
| `post-compact.js` | SessionStart | after start, `/clear`, resume or compaction, puts the language rule and the project's `docs/STATUS.md` back in front of the model |
| `seed-project-memory.sh` | SessionStart | copies the memory templates into the project's memory |
| `post-edit.js` | PostToolUse (Edit, Write) | runs `shellcheck -S error` on a `.sh` file just written |
| `branch-guard.php` | per repo only | refuses edits while the repo is on `main` / `master` (see below) |

The language checks only act when you write in Romanian; with English they stay silent. Most of `stop-check.js` is
Romanian-only too: its promise / apology, claim-without-evidence, denied-search and "you said you did" checks match
Romanian phrases. For English conversations only its raw-test-output check works.

**`decision-lookup.php`** reads `<project>/.claude/decision-sources.json` when it exists:

```json
{ "sources": ["docs/decisions.md", "docs/adr/*.md"] }
```

Without it, it uses whichever of these exist: `docs/decisions.md`, `decisions.md`, `docs/decisions/*.md`,
`docs/adr/*.md`, `docs/STATUS.md`, `AGENTS.md`. No source, no output.

**`branch-guard.php`** is enabled per repo, in that repo's `.claude/settings.local.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Edit|Write|NotebookEdit",
        "hooks": [ { "type": "command", "command": "php \"<home>/.claude/hooks/branch-guard.php\" \"<absolute repo path>\"", "timeout": 10 } ] }
    ]
  }
}
```

**`memory-guard`** knobs: `MEMORY_GUARD_REMOTE_HOSTS` (an ERE of ssh host names) lets `@local` rules ignore
commands sent to those hosts. Rule format, one per line:
`<cwd regex> ;; <command regex> ;; deny|ask ;; <reason>`. A missing or broken rules file blocks every command until it
is fixed (fail-closed).

Turn a hook off: remove its entry from `~/.claude/settings.json` (Claude Code's `/hooks` menu shows them). Turn one
guard rule off: delete or comment out its line in `memory-guard.rules`. The tools rules refuse edits to
`settings.json` and to the guards from inside Claude Code, so make those changes yourself in an editor.

### Git hooks (`core/git-hooks/`)

The branch rules act only inside Claude Code (when `CLAUDECODE` is set). The secret scan runs on every commit, yours
included, and stops one that adds a secret or a `.env` file.

- `pre-commit`: refuses commits on `main`, `master`, `production` and the branch `origin/HEAD` names; scans the
  staged changes for secrets (gitleaks, or built-in patterns) and refuses committed `.env*` files except
  `.example`, `.testing`, `.dist`, `.sample`. A false positive gets `gitleaks:allow` on its line.
- `pre-merge-commit`: refuses merges into those branches.
- `pre-push`: refuses pushes to them (work branches and tags pass). A repo's own `.git/hooks/pre-push` still runs
  when it contains the marker comment `git-guard:run-own-hook`.
- `reference-transaction`: refuses a new branch while `GUARD_MAX_OPEN_BRANCHES` (default 3; `0` turns it off) of your
  branches wait on `origin` as of the last fetch.

With a global `core.hooksPath`, git no longer runs a repo's own `.git/hooks`. The pack's `pre-commit`,
`pre-merge-commit` and `reference-transaction` call the repo's hook of the same name after their own check, and
`pre-push` does when the marker is there. Any other hook type a repo has (`commit-msg`, `prepare-commit-msg`, `post-*`)
stops running; copy it into `~/.claude/git-hooks` or set `core.hooksPath` in that repo instead.

Turn them off: `git config --global --unset core.hooksPath`.

### Agents (`core/agents/`)

`opus-builder` (builds from a settled brief), `sonnet-checker` (checks finished work, changes nothing),
`haiku-worker` (repetitive easy-to-check work), `skeptic` (argues the option you did not pick),
`interrogate-reviewer-opus/-sonnet/-fable` (read-only reviewers for `/interrogate`), `finding-refuter` (tries to prove
the findings of `/project-review` wrong, read-only).

### Commands (`core/commands/`)

`/handoff` and `/resume-handoff` (session handoff through `docs/STATUS.md`), `/update-deps` (package updates that keep
the two-week age rule), `/audit-task`, `/docs-sync`.

### Skills (`core/skills/`)

`after-merge` (when you say a pull request is merged: checks it on GitHub with `gh`, fast-forwards its base branch,
deletes the local work branch only when nothing is lost, never a remote branch; needs `ops/after-merge.sh`),
`brain` (a planning model splits a big job across subagents; it uses `model: fable`, change that line if you do not
have that model), `blast-radius`, `create-verification-skill`, `deliver`, `how`, `interrogate`, `recall` (searches
old sessions; needs `ops/recall.js` and `ops/redact.js`), `review-lenses` (built on ECC,
github.com/affaan-m/ECC), `tdd-fix`, `technical-writing`, `fit-audit` (scores an outside repo's skills or rules
against your own session history and ranks them by fit and benefit; needs `ops/extract-history.js` and
`ops/redact.js`, runs one auditor per group of projects with `model: fable`, like `brain`; start it from a folder you
keep for audits, since it writes the redacted history of every project there).

`/project-review <repo URL | local folder | archive> [--out <folder>] [--focus security|performance|code]` reviews a
colleague's whole project and writes `<out>/<project>/<date>/review.md` for them, in your language. A second review of
the same project says what was solved, what is still there and what is new.

- The project counts as untrusted: static analysis only, nothing from it runs, a local folder is only read. The work
  copy goes to `<out>/_work/`, with the project's own agent instruction files (`CLAUDE.md`, `AGENTS.md`, `.claude/`, ...)
  renamed and `.env` files left out. It can hold the project's secrets: do not send it, delete it when you are done.
- An archive (`.zip`, `.tar`, `.tar.gz`, `.tar.bz2`, `.tar.xz`) is listed and checked first, and refused whole for `..`,
  absolute paths, links that point outside, a password or a suspicious size.
- It uses gitleaks (files and history), semgrep, `composer audit` and `npm audit` when they are installed. The last two
  send the package names from the lock files to Packagist and npm; semgrep downloads its rules.
- It asks once for the default output folder and keeps it in `~/.claude/project-review.json`.

Skills marked `disable-model-invocation: true` start only when you type them.

### Optional: WSL (`optional/wsl/`)

For Windows with WSL: `wsl-run.sh` runs a project's tools inside WSL, `wsl-mirror.sh` keeps an ext4 copy of listed
projects for speed (`mirror-projects.example.txt` → `~/.claude/ops/mirror-projects.txt`), `RULES.md` the matching
rules (test containers with their own network). Settings: `WSL_DISTRO` (default `Debian`), `WSL_MIRROR_ROOT`
(default `$HOME/mirror` inside WSL).

### Optional: tool-call timings (`optional/perf/`)

`tool-times.js` reads the session transcripts in `~/.claude/projects` and prints, per tool, the number of calls,
total, median, p95 and longest time, then the 10 slowest calls. No hook, nothing installed; run it from the pack
folder:

```
node optional/perf/tool-times.js             # last 7 days
node optional/perf/tool-times.js --days 30
node optional/perf/tool-times.js --file <one transcript.jsonl>
```

A time runs from the tool call to its result, so it includes the auto-mode check and any wait for your permission,
not only the run itself. It reads Claude Code's transcript format, which can change between versions.

## Tests

```
node tests/run.js            # memory-guard rules: every rule has cases (slow: several minutes)
node tests/failclosed.js     # memory-guard blocks when its rules are missing or broken
node tests/ask-risky.js      # ask-risky.sh: services, containers, root in WSL
node tests/git-guard.js      # git hooks
node tests/secret-scan.js    # secret scan, with and without gitleaks
node tests/stop-check-em-dash.js; node tests/stop-check-lang.js; node tests/stop-check-raw.js; node tests/stop-check-user-did.js
node tests/lang-gate-subagent.js
node tests/decision-lookup.js
node tests/redact.js
node tests/fit-audit.js      # fit-audit scripts and extract-history.js on small fixtures
node tests/after-merge.js    # after-merge.sh against throwaway repos and a fake gh
node tests/project-review.js # project-review scripts on a hostile fake project: repo, folder, archives
node tests/install.js        # install.js in a throwaway folder with a throwaway git config
node tests/seed-memory.js    # seed-project-memory.sh
node tests/small-hooks.js    # resume-check, post-compact, post-edit, branch-guard
node tests/recall.js
node tests/wsl-scripts.js    # wsl-run.sh (Windows, with a fake wsl.exe) and wsl-mirror.sh (Linux or WSL, needs rsync)
node optional/perf/tool-times.js --self-test
```

They test the files in this folder, in throwaway folders; they never touch your `~/.claude` or git config.
On Windows they look for Git Bash; elsewhere set `GUARD_BASH` if `bash` is not the one you want.
GitHub runs all of them on Linux and Windows for every pull request (`.github/workflows/tests.yml`).

When you add a guard rule, add a case for it in `tests/cases.js` under the rule's key: `run.js` fails a rule
without a case.

## Works well with

Third-party plugins and skills these rules were used next to; none is required:

- superpowers and mattpocock-skills: in the official marketplace, https://github.com/anthropics/claude-plugins-official
- ponytail: https://github.com/DietrichGebert/ponytail
- claude-reflect: https://github.com/bayramannakov/claude-reflect
- modern-web-guidance: https://github.com/GoogleChrome/modern-web-guidance
- database-optimizer, spec-miner, vue-expert, wordpress-pro: https://github.com/jeffallan/claude-skills
- spatie-javascript, spatie-laravel-php, spatie-security, spatie-version-control: https://github.com/spatie/guidelines-skills
- vercel-react-best-practices, vercel-react-native-skills, vercel-react-view-transitions, web-design-guidelines,
  writing-guidelines, vercel-optimize: https://github.com/vercel-labs/agent-skills
- find-skills: https://github.com/vercel-labs/skills
- RTK (command output compression) and the Baalda Vault Optimizer skill: search by name.
