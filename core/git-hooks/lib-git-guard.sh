# shellcheck shell=sh
# PR-only guard, sourced by pre-push, pre-merge-commit, pre-commit and reference-transaction.
# POSIX sh (bash, dash, Git Bash). The agent pushes work branches and opens pull requests; a human
# merges them. No merge into a protected branch in the terminal.

# Waiting branches that block a new one; 0 turns the check off.
GG_LIMIT="${GUARD_MAX_OPEN_BRANCHES:-3}"
case "$GG_LIMIT" in ''|*[!0-9]*) GG_LIMIT=3 ;; esac

gg_zero() {   # gg_zero <oid>: true when the oid is all zeros (a ref created or deleted)
    case "$1" in *[!0]*) return 1 ;; *) return 0 ;; esac
}

gg_default_branch() {   # gg_default_branch [remote]: the branch <remote>/HEAD names, or nothing
    d="$(git symbolic-ref --quiet --short "refs/remotes/${1:-origin}/HEAD" 2>/dev/null)" || return 0
    printf '%s\n' "${d#*/}"
}

gg_protected() {   # gg_protected <branch> [remote]
    case "$1" in main|master|production) return 0 ;; esac
    d="$(gg_default_branch "${2:-origin}")"
    # a push to a URL, or to a remote whose HEAD was never fetched: origin's default branch counts
    [ -n "$d" ] || d="$(gg_default_branch origin)"
    [ -n "$d" ] && [ "$1" = "$d" ]
}

# gg_waiting_list: one line per branch waiting for a merge, "<branch> <subject of its tip>".
# Waiting = a branch on origin (as of the last fetch) that is not protected and whose tip is not
# contained in any protected branch on origin. A PR merged with a merge commit contains the branch's
# tip; a branch deleted after the merge is gone after `git fetch --prune`.
# No origin, or no protected branch on origin: nothing waits.
gg_waiting_list() {
    bases=""
    for b in main master production $(gg_default_branch origin); do
        r="$(git rev-parse -q --verify "refs/remotes/origin/$b" 2>/dev/null)" || continue
        bases="$bases $r"
    done
    [ -n "$bases" ] || return 0
    git for-each-ref --format='%(refname:strip=3) %(objectname)' refs/remotes/origin | while read -r b oid; do
        [ "$b" = HEAD ] && continue
        gg_protected "$b" && continue
        merged=""
        for r in $bases; do
            if git merge-base --is-ancestor "$oid" "$r" 2>/dev/null; then merged=1; break; fi
        done
        [ -n "$merged" ] && continue
        printf '%s %s\n' "$b" "$(git log -1 --format=%s "$oid")"
    done
}

# gg_pace_check: exit status 1 (and the message) when GG_LIMIT or more branches wait.
gg_pace_check() {
    [ "$GG_LIMIT" -gt 0 ] || return 0
    list="$(gg_waiting_list)"
    [ -n "$list" ] || return 0
    n="$(printf '%s\n' "$list" | wc -l | tr -d ' ')"
    [ "$n" -ge "$GG_LIMIT" ] || return 0
    printf '%s\n' "pace limit (~/.claude/git-hooks): $n branches on origin wait for a merge; no new work until their pull requests are merged or closed:" >&2
    printf '%s\n' "$list" | sed 's/^/  /' >&2
    printf '%s\n' "If some are merged already, run git fetch --prune origin and try again (memory note pr-only-to-main). Otherwise tell the user and start nothing new." >&2
    return 1
}
