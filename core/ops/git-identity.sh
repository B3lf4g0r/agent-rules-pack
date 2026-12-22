#!/usr/bin/env bash
# git-identity.sh: the git author and the GitHub account of one repo.
#
#   show  <repo>              author, GitHub account and remote, each with the scope it comes from
#   check <repo>              the account is in gh, may write to the repo on GitHub, and is the one an HTTPS push uses
#   check <repo> --push-url <url>   only what a push to <url> would use; asks nothing on the network (pre-push)
#   gh    <repo> <args...>    runs gh in <repo> with that account's token, for this one command
#
# The settings live only in the repo's own config (git config --local), which its worktrees share:
#   user.name, user.email   the author of the commits
#   agent.ghUser            the account for gh and for a push over HTTPS
# Without agent.ghUser, gh runs as it always did. With it, an account that gh does not have or that has no access
# stops the command: never another account. The active gh account is never changed (every open session shares it), no
# token is printed, and this script changes no config: it prints the commands to run.
# github.com only. File arguments of gh are read from <repo>: give them as absolute paths.
# Exit: 0 fine, 1 stopped (the reason on stderr), 2 usage; "gh" gives gh's own exit code.
set -u

die() { printf 'git-identity: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '4,7p' "$0" | sed 's/^# *//' >&2; exit 2; }

[ $# -ge 2 ] || usage
cmd="$1" repo="$2"; shift 2
cd "$repo" 2>/dev/null || die "no folder $repo"
git rev-parse --git-dir >/dev/null 2>&1 || die "$repo is not a git repository"

# An empty agent.ghUser counts as set, and as unusable.
has_user=""; user="$(git config --local --get agent.ghUser)" && has_user=1

token=""
need_token() {   # fills $token, or stops: gh with an empty GH_TOKEN would use its active account
    [ -n "$user" ] || die "agent.ghUser is set but empty; fix: git config --local agent.ghUser <account>"
    command -v gh >/dev/null 2>&1 || die "gh (GitHub CLI) is not installed or not on PATH"
    token="$(gh auth token --hostname github.com --user "$user" 2>/dev/null)" || token=""
    [ -n "$token" ] \
        || die "gh has no account '$user' (agent.ghUser of this repo); sign in with: gh auth login --hostname github.com"
}

parse_url() {   # parse_url <url>: kind (https|ssh|other), host, url_user, slug; the URL may hold a password: never print it
    local rest="" auth
    kind=other host="" url_user="" slug=""
    case "$1" in
        https://*|http://*) kind=https; rest="${1#*://}" ;;
        ssh://*) kind=ssh; rest="${1#*://}" ;;
        *://*|/*|.*|[A-Za-z]:*|'') return ;;   # another protocol, or a folder
        *:*) kind=ssh; rest="${1%%:*}/${1#*:}" ;;
        *) return ;;
    esac
    auth="${rest%%/*}"; slug="${rest#*/}"
    slug="${slug#/}"; slug="${slug%/}"; slug="${slug%.git}"
    case "$auth" in *@*) url_user="${auth%@*}"; url_user="${url_user%%:*}"; auth="${auth##*@}" ;; esac
    host="$(printf '%s' "${auth%%:*}" | tr '[:upper:]' '[:lower:]')"
}
on_github() {   # the parsed remote is on github.com; an SSH alias (Host in ~/.ssh/config) is resolved by ssh itself
    case "$host" in github.com|www.github.com|ssh.github.com) return 0 ;; esac
    [ "$kind" = ssh ] || return 1
    case "$(ssh -G -- "$host" 2>/dev/null | sed -n 's/^hostname //p')" in github.com|ssh.github.com) return 0 ;; *) return 1 ;; esac
}

fix_lines() {
    cat >&2 <<'EOF'
Fix, run once in this repo (plain "git push" then uses agent.ghUser):
  git config --local --replace-all credential.https://github.com.helper ''
  git config --local --add credential.https://github.com.helper '!f() { [ "$1" = get ] || exit 0; u=$(git config --local agent.ghUser) && t=$(gh auth token --user "$u") && [ -n "$t" ] && printf "username=%s\npassword=%s\n" "$u" "$t" || echo quit=1; }; f'
EOF
}
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }
https_account() {   # https_account <url>: stops unless git would push there with the token of agent.ghUser
    local cred pw=""
    if [ -n "$url_user" ] && [ "$(lower "$url_user")" != "$(lower "$user")" ]; then
        die "the remote URL names the user '$url_user', but agent.ghUser is '$user'; take the user out of the URL (git remote set-url)"
    fi
    # what git itself would use, with every way to prompt closed
    cred="$(printf 'url=%s\n\n' "$1" | GIT_TERMINAL_PROMPT=0 GIT_ASKPASS=true GCM_INTERACTIVE=never git credential fill 2>/dev/null)"
    case "$cred" in *$'\n'password=*) pw="${cred#*$'\n'password=}"; pw="${pw%%$'\n'*}" ;; esac
    [ "$pw" = "$token" ] && return 0
    printf 'git-identity: a push over HTTPS would not use the gh token of %s (agent.ghUser): %s.\n' "$user" \
        "$([ -n "$pw" ] && echo 'git has other credentials for github.com' || echo 'git has no credentials for github.com')" >&2
    fix_lines
    exit 1
}
ssh_note() { echo "SSH remote ($host): the account comes from the SSH key, not from agent.ghUser; not checked."; }

scoped() {   # scoped <key>: "<value> (<scope>)" or "not set"
    local v
    v="$(git config --show-scope --get "$1")" || { echo "not set"; return; }
    echo "${v#*$'\t'} (${v%%$'\t'*})"
}

case "$cmd" in
show)
    [ $# -eq 0 ] || usage
    echo "user.name:    $(scoped user.name)"
    echo "user.email:   $(scoped user.email)"
    if [ -n "$has_user" ]; then echo "agent.ghUser: ${user:-(empty)} (local)"
    else
        echo "agent.ghUser: not set in this repo; gh uses its active account"
        git config --get agent.ghUser >/dev/null && echo "              (a value outside the repo's own config exists and is ignored)"
    fi
    if url="$(git remote get-url --push origin 2>/dev/null)"; then
        scope="$(git config --show-scope --get remote.origin.url)"
        parse_url "$url"
        case "$kind" in
            other) echo "origin:       not an HTTPS or SSH remote (${scope%%$'\t'*})" ;;
            *) echo "origin:       $kind $host $slug${url_user:+, user in the URL: $url_user} (${scope%%$'\t'*})" ;;
        esac
        [ "$kind" = ssh ] && ssh_note
        if [ "$kind" = https ]; then   # scopes only: a helper's text may hold a secret
            for k in credential.helper credential.https://github.com.helper; do
                s="$(git config --show-scope --get-all "$k" | cut -f1 | uniq | paste -sd, -)"
                echo "$k: ${s:-not set}"
            done
        fi
    else echo "origin:       no such remote"
    fi
    ;;
check)
    url="" push=""
    if [ $# -gt 0 ]; then
        if [ "$1" != --push-url ] || [ $# -ne 2 ]; then usage; fi
        push=1 url="$2"
    fi
    [ -n "$has_user" ] || { echo "agent.ghUser is not set in this repo: gh and git use their usual account."; exit 0; }
    [ -n "$push" ] || url="$(git remote get-url --push origin 2>/dev/null)"
    parse_url "$url"
    if [ -n "$push" ]; then   # silent when the account is right
        if [ "$kind" = other ] || ! on_github; then echo "Not a push to github.com: agent.ghUser not checked."
        elif [ "$kind" = ssh ]; then ssh_note
        else need_token; https_account "$url"
        fi
        exit 0
    fi
    need_token
    echo "gh has the account $user."
    [ -n "$(git config --local --get user.email)" ] \
        || echo "user.email is not set in this repo, so commits are refused; fix: git config --local user.email <address>"
    if [ "$kind" = other ] || ! on_github; then echo "origin is not on github.com: access not checked."; exit 0; fi
    push_ok="$(GH_TOKEN="$token" gh api --hostname github.com "repos/$slug" --jq .permissions.push 2>&1)" \
        || die "$user cannot open $slug on GitHub: $(printf '%s' "$push_ok" | tail -n 1)"
    [ "$push_ok" = true ] || die "$user can read $slug on GitHub, but not write to it"
    echo "$user can write to $slug."
    if [ "$kind" = ssh ]; then ssh_note
    else https_account "$url"; echo "A push over HTTPS uses $user."
    fi
    ;;
gh)
    [ $# -gt 0 ] || usage
    # "auth" would print a token, or change the account of every open session
    [ "$1" != auth ] || die "gh auth is not run through this script"
    if [ -n "$has_user" ]; then need_token; export GH_TOKEN="$token"; fi
    exec gh "$@"
    ;;
*) usage ;;
esac
