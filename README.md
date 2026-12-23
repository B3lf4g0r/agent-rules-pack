# Claude Code rules pack

Working rules, hooks and skills for Claude Code. The rules tell the agent how to work: propose, then wait; verify
before claiming; make the smallest change; reach `main` only through a pull request. The hooks enforce the parts that a
script can check.

Everything here is plain text you can read before you install it. Nothing phones home.

- [Install](#install)
- [Skills](#skills): what you can ask for, grouped by what you want to do
- [Commands](#commands)
- [Agents](#agents)
- [Rules](#rules)
- [Claude Code hooks](#claude-code-hooks)
- [Git hooks](#git-hooks)
- [Git author and GitHub account per project](#git-author-and-github-account-per-project)
- [Optional parts](#optional-parts)
- [Tests](#tests)
- [Works well with](#works-well-with)

## Install

```
node install.js --dry-run      # shows what would change
node install.js                # installs into ~/.claude
node install.js --with-wsl     # also the optional WSL helpers
```

Restart Claude Code afterwards.

### What the installer does

- It copies `core/` into `~/.claude`: `CLAUDE.md`, `memory-templates/`, `hooks/`, `git-hooks/`, `agents/`, `commands/`,
  `skills/` and `ops/`.
- It asks before it replaces a file that exists and differs, and keeps a `.bak-<time>` copy.
- If you keep your own `CLAUDE.md`, it puts the pack's next to it as `CLAUDE.pack.md`. To load that file, add the line
  `@CLAUDE.pack.md` to your `CLAUDE.md`.
- It merges the hooks of `settings-hooks.json` into `~/.claude/settings.json` and keeps the old file as
  `settings.json.bak-<time>`:
  - It skips a hook whose script (`hooks/<file>`) already runs for the same event and matcher, however you wrote the
    command. Your own arguments stay (`kept yours: ...`).
  - It asks before it changes a `timeout` or `onFailure` of yours.
  - If your `settings.json` is not valid JSON, it adds no hooks and says so.
- It asks before it sets git's global `core.hooksPath` to `~/.claude/git-hooks`. This replaces any value you have, and
  each repo's own `.git/hooks` no longer run by themselves. [Git hooks](#git-hooks) says which ones the pack still calls.

| Option | Effect |
|---|---|
| `--target <dir>` | installs into another folder; for testing only, since the hooks read their rules from `~/.claude/hooks` |
| `--no-settings` | leaves `settings.json` alone |
| `--no-git` | does not offer to set `core.hooksPath` |

A custom `CLAUDE_CONFIG_DIR` is not supported: several hooks look in `~/.claude`. Only `ops/recall.js` reads the
variable.

### Requirements

| Tool | Needed for | Without it |
|---|---|---|
| Claude Code 2.1.295+ | `memory-guard` blocking a call when the hook itself fails (`onFailure`) | a hook that crashes or times out lets the call through |
| Node.js 18+ | `install.js`, every `.js` hook, the tests | nothing works |
| bash (Git Bash on Windows) | `memory-guard.sh`, `ask-risky.sh`, `seed-project-memory.sh`, the git hooks | those hooks fail; `memory-guard` then blocks (fail-closed) |
| git 2.26+ | `git-identity.sh show` | `show` reports every value as "not set" |
| PHP 8+ | `decision-lookup.php`, `branch-guard.php` | the installer leaves those hooks out |
| gitleaks | the secret scan in `pre-commit` | a built-in pattern list is used |
| shellcheck | `post-edit.js`, which lints a `.sh` file the moment it is written | silent |
| `gh` CLI | pull requests, `/after-merge`, an account per project | the agent hands you the command |
| Python 3.8+ | `/project-review` on an archive | repo URLs and folders still work |
| semgrep, Composer, npm | extra scanners of `/project-review` | the report lists them as "not run" |

Tested on Windows (Git Bash) and Linux. macOS ships bash 3.2 and BSD grep, so run the tests there before you rely on the
guards.

## Skills

"Typed" skills start only when you type `/<name>`. "Auto" skills also start when your request matches what they do.

### Understand code and past work

| Skill | Use it to | Starts |
|---|---|---|
| `how` | get an explanation of how a part of the code works, read from the code now | Typed |
| `recall` | find what was said or decided in an old session on this machine | Auto |

### Change code

| Skill | Use it to | Starts |
|---|---|---|
| `brain` | split a big job between a planning model and subagents | Typed |
| `tdd-fix` | fix a bug with a failing test first | Auto |
| `create-verification-skill` | generate a project skill that drives the real app the way a user does | Typed |

### Review

| Skill | Use it to | Starts |
|---|---|---|
| `review-lenses` | check a diff against lists for PHP and Laravel, WordPress, Vue and Inertia, error handling and tests | Auto |
| `blast-radius` | find what a change can break outside its diff | Typed |
| `interrogate` | have three reviewers on different models attack a large or risky diff | Typed |
| `project-review` | review a colleague's whole project without running it ([details](#project-review)) | Typed |
| `fit-audit` | score how well an outside skill or rule pack fits your work ([details](#fit-audit)) | Auto |

### Ship and write

| Skill | Use it to | Starts |
|---|---|---|
| `deliver` | take the main branch to the project's staging and live environments | Typed |
| `after-merge` | clean up locally after you merged a pull request on GitHub | Auto |
| `technical-writing` | write docs, changelogs and pull request text to one standard | Auto |

### Good to know

- `brain` and `fit-audit` use `model: fable`. If you do not have that model, change the line.
- `after-merge` checks the pull request with `gh`, brings its base branch up to date, and deletes the local work branch
  only when nothing is lost. It never deletes a remote branch.
- `review-lenses` is built on ECC (https://github.com/affaan-m/ECC).
- Some skills need scripts from `~/.claude/ops`: `after-merge` needs `after-merge.sh` and `git-identity.sh`, `deliver`
  needs `git-identity.sh`, `recall` needs `recall.js` and `redact.js`, `fit-audit` needs `extract-history.js` and
  `redact.js`. The installer copies all of them.

### project-review

```
/project-review <repo URL | local folder | archive> [--out <folder>] [--focus security|performance|code]
```

It writes `<out>/<project>/<date>/review.md` for the project's author, in your language. A second review of the same
project says what was solved, what is still there and what is new.

- **The project counts as untrusted.** The review is static analysis only: nothing from the project runs, and a local
  folder is only read.
- **The work copy can hold the project's secrets.** It goes to `<out>/_work/`, without the `.env` files and with the
  project's own agent instruction files (`CLAUDE.md`, `AGENTS.md`, `.claude/` and similar) renamed. Do not send it, and
  delete it when you are done.
- **Archives are checked before they are unpacked** (`.zip`, `.tar`, `.tar.gz`, `.tar.bz2`, `.tar.xz`). An archive with
  `..`, absolute paths, links that point outside, a password or a suspicious size is refused whole.
- **Scanners run when they are installed**: gitleaks (files and history), semgrep, `composer audit` and `npm audit`. The
  last two send the package names from the lock files to Packagist and npm. semgrep downloads its rules.
- It asks once for the default output folder and keeps it in `~/.claude/project-review.json`.

### fit-audit

It scores an outside repo's skills or rules against your own session history and ranks them by fit and benefit, with one
auditor per group of projects. Start it from a folder you keep for audits: it writes the redacted history of every
project there.

## Commands

| Command | Use it to |
|---|---|
| `/handoff` | write the handoff note for a new session and bring `docs/STATUS.md` up to date |
| `/resume-handoff` | start a new session from that note, checked against the real state |
| `/update-deps` | update Composer and npm packages, none younger than two weeks |
| `/docs-sync` | find the docs, TODO items and status notes that fell behind the code |
| `/audit-task` | run an audit under fixed ground rules: backup, proposed diffs, a report, no commits |

## Agents

| Agent | Role |
|---|---|
| `opus-builder` | builds from a settled brief |
| `sonnet-checker` | checks finished work against its brief; changes nothing |
| `haiku-worker` | does repetitive work that is easy to check |
| `skeptic` | argues for the option you did not pick |
| `interrogate-reviewer-opus`, `-sonnet`, `-fable` | the read-only reviewers of `/interrogate` |
| `finding-refuter` | tries to prove the findings of `/project-review` wrong; read-only |

## Rules

`core/CLAUDE.md` is the global instruction file: binding rules, how to work, files and shell, subagents, version control,
remote environments, testing, approvals and communication.

`core/memory-templates/` holds one rule per file. At session start, the `seed-project-memory.sh` hook copies each one into
the project's memory and overwrites a copy that differs. Edit the template, never a project's copy. `index-lines.txt`
gives each note its line in the project's `MEMORY.md`.

To turn a note off, delete it from `~/.claude/memory-templates/`, delete its line from `index-lines.txt`, and delete the
copies in the projects' memory folders. Then add its file name to `~/.claude/memory-templates/skip.txt`, one name per line,
or the next install adds it back. The installer lists each note it skips; a misspelled name gives no error.

## Claude Code hooks

| Hook | Event | What it does |
|---|---|---|
| `memory-guard.sh` with `memory-guard.rules` | PreToolUse (Bash, PowerShell) | checks each command, and the `.sh` scripts it runs, against the rules: `deny` blocks with the reason, `ask` makes you confirm |
| `memory-guard.sh` with `memory-guard-tools.rules` | PreToolUse (Edit, Write, Skill) | the same for file edits and skill calls, for example no edits to `settings.json` or to the guards themselves |
| `ask-risky.sh` | PreToolUse (Bash, PowerShell) | asks before a command stops services, touches containers or runs as root in WSL |
| `lang-gate.js` with `lang-drift.js` | PreToolUse (all) | when you write in Romanian, refuses a progress line or tool description in another language |
| `large-read.js` | PreToolUse (Read) | refuses a whole read of a text file over 1000 lines in the main session; the question goes to `haiku-worker`, or the file is read by range |
| `stop-check.js` | Stop | sends the reply back once when it changed language, promised instead of naming a rule, claimed a result with no tool run, hid raw test output, ignored something you said you did, or asked you to run "the command above" instead of writing it there |
| `decision-lookup.php` | UserPromptSubmit, Stop | shows the model the recorded decisions that match your prompt; holds back a question that a recorded decision already answers |
| `resume-check.js` | UserPromptSubmit | after a long pause or with a very large context, suggests a handoff and a new session |
| `post-compact.js` | SessionStart | after start, `/clear`, resume or compaction, shows the model the language rule and the project's `docs/STATUS.md` again |
| `seed-project-memory.sh` | SessionStart | copies the memory templates into the project's memory |
| `post-edit.js` | PostToolUse (Edit, Write) | runs `shellcheck -S error` on a `.sh` file just written |
| `branch-guard.php` | per repo only | refuses edits while the repo is on `main` or `master` ([setup](#branch-guardphp)) |

**Turn a hook off:** remove its entry from `~/.claude/settings.json`; the `/hooks` menu of Claude Code shows them.
**Turn one guard rule off:** delete or comment out its line in `memory-guard.rules`. The tools rules refuse these edits
from inside Claude Code, so make them yourself in an editor.

**Language:** the language checks act only when you write in Romanian. Most of `stop-check.js` matches Romanian phrases
too. In an English conversation, only its raw-test-output and "command above" checks work.

### memory-guard

Each rule is one line: `<cwd regex> ;; <command regex> ;; deny|ask ;; <reason>`. A missing or broken rules file blocks
every command until you fix it (fail-closed).

- `MEMORY_GUARD_REMOTE_HOSTS`, an ERE of ssh host names, lets `@local` rules ignore commands sent to those hosts.
- In a repo that sets `agent.ghUser`, a `gh` command typed directly is refused, and the reason gives the form to use
  ([more](#git-author-and-github-account-per-project)). It looks at the folder of the session: a `gh` command aimed at
  another folder is not seen.

### decision-lookup.php

It reads `<project>/.claude/decision-sources.json` when the file exists:

```json
{ "sources": ["docs/decisions.md", "docs/adr/*.md"] }
```

Without it, the hook uses whichever of these exist: `docs/decisions.md`, `decisions.md`, `docs/decisions/*.md`,
`docs/adr/*.md`, `docs/STATUS.md`, `AGENTS.md`. With no source, it prints nothing.

### branch-guard.php

Turn it on per repo, in that repo's `.claude/settings.local.json`:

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

## Git hooks

| Hook | What it refuses | Acts on |
|---|---|---|
| `pre-commit` | a commit on `main`, `master`, `production` or the branch `origin/HEAD` names | the agent |
| `pre-commit` | a commit that adds a secret or a `.env*` file | everyone |
| `pre-commit` | a commit in a repo that sets `agent.ghUser` but not its own `user.email` | everyone |
| `pre-merge-commit` | a merge into those branches | the agent |
| `pre-push` | a push to those branches; work branches and tags pass | the agent |
| `pre-push` | a push over HTTPS to github.com with another account than `agent.ghUser` | everyone |
| `reference-transaction` | a new branch while 3 of your branches wait on `origin`, as of the last fetch | the agent |

"The agent" means a shell inside Claude Code (`CLAUDECODE` is set).

- **Secret scan:** gitleaks, or built-in patterns without it. `.env` files that end in `.example`, `.testing`, `.dist` or
  `.sample` pass. For a false positive, put `gitleaks:allow` on its line.
- **Waiting branches:** `GUARD_MAX_OPEN_BRANCHES` changes the limit of 3; `0` turns it off.
- **A repo's own hooks:** with a global `core.hooksPath`, git no longer runs `.git/hooks`. The pack's `pre-commit`,
  `pre-merge-commit` and `reference-transaction` call the repo's hook of the same name after their own check. `pre-push`
  does so when the repo's hook contains the comment `git-guard:run-own-hook`. Other hook types (`commit-msg`,
  `prepare-commit-msg`, `post-*`) stop running: copy them into `~/.claude/git-hooks`, or set `core.hooksPath` in that
  repo.

Turn them all off: `git config --global --unset core.hooksPath`.

## Git author and GitHub account per project

When you use more than one GitHub account, a repo can name its own. The settings live in the repo's local git config, and
its worktrees share them. Without `agent.ghUser`, everything works as before.

### Set it up

Sign in to each account once with `gh auth login`. Then, in the repo:

```bash
git config --local user.name "<name>"
git config --local user.email "<address>"
git config --local agent.ghUser "<GitHub account>"
bash ~/.claude/ops/git-identity.sh check .
```

If the remote uses HTTPS and git would push with another account, `check` prints two more `git config` lines. Run them
once. They make git ask `gh` for the token of `agent.ghUser`, so a plain `git push` uses the right account.

To undo the setup, remove both settings. The credential lines without `agent.ghUser` stop every HTTPS access to
github.com from that repo:

```bash
git config --local --unset agent.ghUser
git config --local --unset-all credential.https://github.com.helper
```

### The script

| `git-identity.sh` | What it does |
|---|---|
| `show <repo>` | shows the author, the account and the remote, and whether each value is local or global |
| `check <repo>` | checks that `gh` has the account, that it can write to the repo, and that an HTTPS push uses it |
| `gh <repo> <args>` | runs `gh` with that account's token, for this one command |

- **It never takes another account.** If `gh` does not have the account, or the account has no access, the command stops.
- **It never runs `gh auth switch`,** which changes the account of every open session, and it never prints a token.
- **It never changes the git config.** It prints the commands for you to run.
- **SSH remotes:** the account comes from the SSH key. The script says so and does not guess.
- **File arguments** of `gh` are read from the repo folder: give them as absolute paths.

### Limits

- It covers github.com only.
- `pre-commit` does not run on a rebase or a cherry-pick, and `git commit --author` overrides the author.
- `pre-push` does not see an authentication header set by hand in the git config (`http.extraHeader`).
- To push once with another account on purpose, use `git push --no-verify` in your own terminal. The agent is refused
  that option.

## Optional parts

### WSL (`optional/wsl/`)

For Windows with WSL:

- `wsl-run.sh` runs a project's tools inside WSL.
- `wsl-mirror.sh` keeps an ext4 copy of the listed projects, for speed. Copy `mirror-projects.example.txt` to
  `~/.claude/ops/mirror-projects.txt` to list them.
- `RULES.md` holds the matching rules, such as test containers with their own network.

Settings: `WSL_DISTRO` (default `Debian`) and `WSL_MIRROR_ROOT` (default `$HOME/mirror` inside WSL).

### Tool-call timings (`optional/perf/`)

`tool-times.js` reads the session transcripts in `~/.claude/projects`. For each tool it prints the number of calls and the
total, median, p95 and longest time, then the 10 slowest calls. It installs nothing; run it from the pack folder:

```
node optional/perf/tool-times.js             # last 7 days
node optional/perf/tool-times.js --days 30
node optional/perf/tool-times.js --file <one transcript.jsonl>
```

A time runs from the tool call to its result, so it includes the auto-mode check and any wait for your permission. The
script reads Claude Code's transcript format, which can change between versions.

## Tests

The tests use the files in this folder and throwaway folders. They never touch your `~/.claude` or git config. GitHub runs
all of them on Linux and Windows for every pull request (`.github/workflows/tests.yml`).

| Test | Covers |
|---|---|
| `node tests/run.js` | the `memory-guard` rules (slow: several minutes) |
| `node tests/failclosed.js` | `memory-guard` blocks when its rules are missing or broken |
| `node tests/ask-risky.js` | `ask-risky.sh`: services, containers, root in WSL |
| `node tests/git-guard.js` | the branch rules of the git hooks |
| `node tests/git-identity.js` | `git-identity.sh` and its callers, with a fake `gh` and two accounts |
| `node tests/secret-scan.js` | the secret scan, with and without gitleaks |
| `node tests/after-merge.js` | `after-merge.sh`, with throwaway repos and a fake `gh` |
| `node tests/stop-check-command-pointer.js`, `stop-check-em-dash.js`, `stop-check-lang.js`, `stop-check-raw.js`, `stop-check-user-did.js` | `stop-check.js` |
| `node tests/lang-gate-subagent.js` | `lang-gate.js` |
| `node tests/decision-lookup.js` | `decision-lookup.php` |
| `node tests/small-hooks.js` | `resume-check`, `post-compact`, `post-edit`, `large-read`, `branch-guard` |
| `node tests/seed-memory.js` | `seed-project-memory.sh` |
| `node tests/install.js` | `install.js`, in a throwaway folder with a throwaway git config |
| `node tests/project-review.js` | the `project-review` scripts on a hostile fake project: repo, folder, archives |
| `node tests/fit-audit.js` | the `fit-audit` scripts and `extract-history.js` |
| `node tests/recall.js`, `node tests/redact.js` | `recall.js` and `redact.js` |
| `node tests/wsl-scripts.js` | `wsl-run.sh` (Windows, with a fake `wsl.exe`) and `wsl-mirror.sh` (Linux or WSL, needs rsync) |
| `node optional/perf/tool-times.js --self-test` | `tool-times.js` |

On Windows the tests look for Git Bash. Elsewhere, set `GUARD_BASH` if `bash` is not the one you want.

When you add a guard rule, add a case for it in `tests/cases.js` under the rule's key: `run.js` fails a rule without a
case.

## Works well with

These third-party plugins and skills were used next to the pack. None is required.

| Plugin or skills | Where |
|---|---|
| superpowers, mattpocock-skills | https://github.com/anthropics/claude-plugins-official |
| ponytail | https://github.com/DietrichGebert/ponytail |
| claude-reflect | https://github.com/bayramannakov/claude-reflect |
| modern-web-guidance | https://github.com/GoogleChrome/modern-web-guidance |
| database-optimizer, spec-miner, vue-expert, wordpress-pro | https://github.com/jeffallan/claude-skills |
| spatie-javascript, spatie-laravel-php, spatie-security, spatie-version-control | https://github.com/spatie/guidelines-skills |
| vercel-react-best-practices, vercel-react-native-skills, vercel-react-view-transitions, web-design-guidelines, writing-guidelines, vercel-optimize | https://github.com/vercel-labs/agent-skills |
| find-skills | https://github.com/vercel-labs/skills |
| RTK (command output compression), Baalda Vault Optimizer | search by name |
