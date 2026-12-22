#!/usr/bin/env bash
# after-merge.sh <repo> [--dry-run] [PR number ...]
#
# Run when the user says a pull request was merged on GitHub. Checks the PR on GitHub, brings the local
# base branch up to date and removes the local head branch only when nothing can be lost.
#   1. No number: the merged PR whose head is the current branch; several or none -> list and stop.
#   2. gh: the PR must be MERGED; its base branch, final head commit and merge commit come from GitHub.
#   3. Stops on uncommitted changes to tracked files, a git operation in progress, or a test / build /
#      deploy process working in the repo. Never stashes, resets or cleans.
#   4. git fetch --prune origin, switch to the PR's base, fast-forward it, check the merge commit is in.
#   5. The local head branch goes only when its tip is exactly the PR's final commit: git branch -d when
#      the base contains it; after a squash or rebase merge the script prints FORCE_DELETE: <branch> <sha>
#      and the caller runs the force delete as its own command (so the guard asks at that moment only).
#      A branch with other commits, used by a worktree or the base of an open PR stays, with the reason.
#      Remote branches are never deleted.
# Safe to run again. Last line: RESULT: OK (exit 0) or STOP: <reason> (exit 1); usage errors exit 2.
set -u

repo="" dry="" prs=()
for a in "$@"; do
    case "$a" in
        --dry-run) dry=1 ;;
        -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
        -*) echo "after-merge: unknown option $a" >&2; exit 2 ;;
        *) if [ -z "$repo" ]; then repo="$a"; else prs+=("$a"); fi ;;
    esac
done
[ -n "$repo" ] || { echo "usage: after-merge.sh <repo> [--dry-run] [PR number ...]" >&2; exit 2; }

stop() { printf 'STOP: %s\n' "$*"; exit 1; }
say() { printf '%s\n' "$*"; }
act() {   # act <command...>: run it, or only show it with --dry-run
    if [ -n "$dry" ]; then say "would run: $*"; return 0; fi
    "$@"
}

for n in "${prs[@]+"${prs[@]}"}"; do
    case "$n" in ''|*[!0-9]*) stop "'$n' is not a PR number" ;; esac
done
identity="$(cd "$(dirname "$0")" && pwd)/git-identity.sh"
cd "$repo" 2>/dev/null || stop "no folder $repo"
top="$(git rev-parse --show-toplevel 2>/dev/null)" || stop "$repo is not a git repository"
top="$(cd "$top" && pwd)"
gd="$(git rev-parse --git-dir)"
git remote get-url origin >/dev/null 2>&1 || stop "the repo has no remote named origin"

# --- gh: present and signed in (its output is discarded: no token is ever printed)
command -v gh >/dev/null 2>&1 || stop "gh (GitHub CLI) is not installed; install it and run gh auth login"
if git config --local --get agent.ghUser >/dev/null; then
    chk="$(bash "$identity" check . 2>&1)" || { say "$chk"; stop "this repo's GitHub account (agent.ghUser) cannot be used, see above; nothing was changed"; }
else
    gh auth status >/dev/null 2>&1 || stop "gh is not signed in or this account has no access (check with: gh auth status)"
fi
ghq() {   # ghq <args...>: gh with the repo's own account, its error shown in one line on failure
    local out
    out="$(bash "$identity" gh . "$@" 2>&1)" || { say "gh $1 $2 failed: $(printf '%s' "$out" | head -n 1)" >&2; return 1; }
    printf '%s' "$out"
}

# --- 1. which PRs
cur="$(git symbolic-ref --short -q HEAD)" || stop "HEAD is detached; give the PR number"
if [ ${#prs[@]} -eq 0 ]; then
    found="$(ghq pr list --head "$cur" --state merged --json number,title --jq '.[] | "#\(.number) \(.title)"')" || stop "could not list the PRs of branch $cur"
    count="$(printf '%s' "$found" | grep -c .)"
    if [ "$count" -eq 1 ]; then
        prs=("$(printf '%s' "$found" | sed 's/^#\([0-9]*\).*/\1/')")
    elif [ "$count" -gt 1 ]; then
        say "Several merged PRs have $cur as head:"; say "$found" | sed 's/^/  /'
        stop "give the PR number(s)"
    else
        def="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null)"; def="${def#origin/}"
        case "$cur" in
            main|master|production|"$def") ;;
            *) stop "no merged PR has $cur as head; give the PR number(s)" ;;
        esac
        say "On $cur and no PR given: nothing to clean, only checking $cur is up to date."
    fi
fi

# --- 2. state on GitHub (read only)
base="" heads=() oids=() merges=()
for n in "${prs[@]+"${prs[@]}"}"; do
    line="$(ghq pr view "$n" --json state,baseRefName,headRefName,headRefOid,mergeCommit \
        --jq '[.state, .baseRefName, .headRefName, .headRefOid, (.mergeCommit.oid // "")] | @tsv')" \
        || stop "could not read PR #$n on GitHub"
    IFS=$'\t' read -r st b h oid mc <<<"$line"
    [ "$st" = MERGED ] || stop "PR #$n is $st on GitHub, not merged; nothing was changed"
    [ -n "$mc" ] || stop "PR #$n is merged but GitHub gives no merge commit"
    if [ -z "$base" ]; then base="$b"
    elif [ "$b" != "$base" ]; then stop "the PRs go into different branches ($base, $b); run once per branch"
    fi
    say "PR #$n: $h -> $b, merge commit ${mc:0:10}"
    heads+=("$h"); oids+=("$oid"); merges+=("$mc")
done
[ -n "$base" ] || base="$cur"

# --- 3. nothing in progress in this repo
dirty="$(git status --porcelain --untracked-files=no)"
if [ -n "$dirty" ]; then
    say "Uncommitted changes:"; say "$dirty" | sed 's/^/  /'
    stop "commit or set aside these changes first; nothing was changed"
fi
for f in index.lock MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply BISECT_LOG; do
    [ -e "$gd/$f" ] && stop "a git operation is in progress ($gd/$f); nothing was changed"
done
busy_procs() {   # processes (not this script or its callers) whose working folder is in the repo and look like a run
    [ -r /proc/self/cmdline ] || return 0
    local anc=" $$ " p=$$ i=0 d pid cwd cmd long
    while [ $i -lt 64 ]; do
        p="$(cat "/proc/$p/ppid" 2>/dev/null || sed -n 's/^PPid:[[:space:]]*//p' "/proc/$p/status" 2>/dev/null)"
        case "$p" in ''|0|1) break ;; esac
        anc="$anc$p "; i=$((i + 1))
    done
    for d in /proc/[0-9]*; do
        pid="${d#/proc/}"
        case "$anc" in *" $pid "*) continue ;; esac
        cwd="$(readlink "$d/cwd" 2>/dev/null)" || continue
        # a process started from a short Windows name (RUNNER~1) shows that name here; $top is always the long one
        case "$cwd" in *~[0-9]*) long="$(cygpath -wl "$cwd" 2>/dev/null)" && cwd="$(cygpath -u "$long")" ;; esac
        case "$cwd" in "$top"|"$top"/*) ;; *) continue ;; esac
        cmd="$(tr '\0' ' ' <"$d/cmdline" 2>/dev/null)"
        case "$cmd" in
            *artisan*|*phpunit*|*pest*|*paratest*|*vitest*|*jest*|*"npm run"*|*"npm test"*|*deploy*|*release*|*rsync*)
                printf '  %s %s\n' "$pid" "$cmd" ;;
        esac
    done
}
busy="$(busy_procs)"
if [ -n "$busy" ]; then
    say "Running in this repo:"; say "$busy"
    stop "a test, build or deploy run is working in this repo; wait for it to end; nothing was changed"
fi

# --- 4. bring the base branch up to date
act git fetch --prune --quiet origin || stop "git fetch failed"
git rev-parse -q --verify "refs/remotes/origin/$base" >/dev/null || stop "origin has no branch $base"
before="$(git rev-parse -q --verify "refs/heads/$base")"
if [ "$cur" != "$base" ]; then
    if [ -n "$before" ]; then act git switch --quiet "$base" || stop "could not switch to $base"
    else act git switch --quiet --track -c "$base" "origin/$base" || stop "could not create $base from origin/$base"
    fi
fi
if [ -n "$before" ]; then
    act git merge --ff-only --quiet "origin/$base" \
        || stop "$base has local commits that origin/$base does not have; it cannot be fast-forwarded"
fi
for mc in "${merges[@]+"${merges[@]}"}"; do
    [ -n "$dry" ] && break
    git merge-base --is-ancestor "$mc" HEAD 2>/dev/null || stop "merge commit ${mc:0:10} is not in $base after the update"
done
after="$(git rev-parse -q --verify "refs/heads/$base")"
changed=""; [ "$before" != "$after" ] && changed=1

# --- 5 / 6. the local head branches
contains() { if [ -n "$dry" ]; then git merge-base --is-ancestor "$1" "origin/$base"; else git merge-base --is-ancestor "$1" HEAD; fi; }
worktrees="$(git worktree list --porcelain)"
for i in "${!heads[@]}"; do
    h="${heads[$i]}" oid="${oids[$i]}"
    if ! tip="$(git rev-parse -q --verify "refs/heads/$h")"; then
        say "Branch $h: already gone locally."
    elif [ "$h" = "$base" ]; then
        say "Branch $h: kept, it is the base branch."
    elif printf '%s\n' "$worktrees" | grep -qx "branch refs/heads/$h"; then
        say "Branch $h: kept, a worktree uses it ($(printf '%s\n' "$worktrees" | grep -B2 -x "branch refs/heads/$h" | sed -n 's/^worktree //p'))."
    elif ! open="$(ghq pr list --base "$h" --state open --json number --jq '.[].number')"; then
        say "Branch $h: kept, GitHub could not say whether an open PR starts from it; run again later."
    elif [ -n "$open" ]; then
        say "Branch $h: kept, open PR(s) start from it: $(printf '%s' "$open" | tr '\n' ' ')"
    elif [ "$tip" != "$oid" ]; then
        if git cat-file -e "$oid^{commit}" 2>/dev/null; then
            extra="$(git log --oneline "$oid..$tip")"
            if [ -n "$extra" ]; then
                say "Branch $h: kept, it has commits that are not in the PR:"; say "$extra" | sed 's/^/  /'
            else
                say "Branch $h: kept, its tip ${tip:0:10} is behind the PR's final commit ${oid:0:10}."
            fi
        else
            say "Branch $h: kept, its tip ${tip:0:10} differs from the PR's final commit ${oid:0:10}."
        fi
    elif contains "$tip"; then
        act git branch --quiet -d "$h" || stop "git branch -d $h failed"
        [ -n "$dry" ] || say "Branch $h: deleted (its commits are in $base)."
        changed=1
    else
        say "Branch $h: squash or rebase merge; its tip is the PR's final commit, so a force delete loses nothing."
        say "FORCE_DELETE: $h $tip"
        changed=1
    fi
    if git rev-parse -q --verify "refs/remotes/origin/$h" >/dev/null && ! git merge-base --is-ancestor "origin/$h" "origin/$base"; then
        say "  origin/$h is still on GitHub and counts toward the pace limit until it is deleted there (GitHub setting: Automatically delete head branches)."
    fi
done

# --- CI on the merge commits: only what failed or still runs
for mc in "${merges[@]+"${merges[@]}"}"; do
    if ci="$(ghq run list --commit "$mc" --json name,status,conclusion \
        --jq '.[] | select(.status != "completed" or (.conclusion != "success" and .conclusion != "skipped" and .conclusion != "neutral")) | "\(.name): \(.status) \(.conclusion)"')"; then
        [ -n "$ci" ] && { say "CI on ${mc:0:10} (failed or not finished):"; say "$ci" | sed 's/^/  /'; }
    else
        say "CI on ${mc:0:10}: unknown (gh run list failed)."
    fi
done

if [ -n "$dry" ]; then say "Dry run: nothing was changed."
else
    say "Now on $(git symbolic-ref --short -q HEAD) at $(git log -1 --format='%h %s')."
    [ -n "$changed" ] || say "Already up to date: nothing to do."
fi
say "RESULT: OK"
