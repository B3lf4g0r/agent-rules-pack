#!/usr/bin/env bash
# PreToolUse hook (Bash|PowerShell, and Edit|Write|Skill against
# memory-guard-tools.rules), every project: puts the memory note that
# governs a command in front of the model at the moment it runs it, instead of
# relying on the model to remember. Rules: ~/.claude/hooks/memory-guard.rules.
# The command and every *.sh script it runs are checked ("@cmd " rules: the
# command only); the first matching rule wins, a deny before any ask.
# Silent (exit 0, no output) otherwise.
# Fails closed: a missing rules file, or a rule whose regex grep -E rejects
# (exit 2), stops the call with the reason instead of letting it through
# unchecked: deny for the command rules, ask for the Edit/Write/Skill rules (a
# deny there would also block the Edit that repairs the file).
set -u
in="$(cat)"
tool="$(printf '%s' "$in" | sed -n 's/.*"tool_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
# Edit / Write / Skill calls have their own rules (memory-guard-tools.rules):
# the command rules match the whole hook input and would fire on edited text.
case "$tool" in
    Bash|PowerShell) rules="$HOME/.claude/hooks/memory-guard.rules"; broken=deny ;;
    *) rules="$HOME/.claude/hooks/memory-guard-tools.rules"; broken=ask ;;
esac

say() {   # say <deny|ask> <reason>: print the decision and stop
    local r="${2//\\/\\\\}"; r="${r//\"/\\\"}"
    printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"%s","permissionDecisionReason":"memory-guard: %s"}}\n' "$1" "$r"
    exit 0
}
[ -f "$rules" ] || say "$broken" "$rules is missing, so no rule can be checked; every call it governs is stopped until the file is restored."

cwd="$(printf '%s' "$in" | sed -n 's/.*"cwd"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"

# The text to judge: the hook input plus the scripts the command runs.
text="$in"
# A script path may be /c/..., /mnt/c/..., C:/... or C:\\... (JSON-escaped), or relative to cwd.
topath() {   # topath <path as written>: print it as a Git Bash path
    local p="${1//\\\\//}"
    case "$p" in
        /mnt/[a-z]/*) p="/${p:5:1}/${p:7}" ;;
        [A-Za-z]:/*) p="/$(tr 'A-Z' 'a-z' <<<"${p:0:1}")/${p:3}" ;;
    esac
    printf '%s' "$p"
}
cwdp="$(topath "$cwd")"
# "@cmd " rules judge the command field only, kept with its "command":"…" wrapper so a rule may anchor on it;
# the description and other fields stay out (a description quoting "sed -i" must not deny a plain grep).
# An input whose command cannot be extracted is judged whole.
cmdtext="$(grep -Eo '"command"[[:space:]]*:[[:space:]]*"([^"\\]|\\.)*"' <<<"$in" | head -n 1)"
[ -n "$cmdtext" ] || cmdtext="$in"
# Script paths written from the home folder (~/, $HOME/, ${HOME}/, "$HOME"/) read as the path they name.
pathtext="${cmdtext//\\\"\$HOME\\\"\//$HOME/}"
pathtext="${pathtext//\\\"\$\{HOME\}\\\"\//$HOME/}"
pathtext="${pathtext//\$\{HOME\}\//$HOME/}"
pathtext="${pathtext//\$HOME\//$HOME/}"
pathtext="${pathtext//\~\//$HOME/}"
# A script is judged only when the command runs it: bash / sh / source / . <path>, ./x.sh, an absolute path at the
# head of a command (also after nohup / exec / time / xargs / timeout N), or every script named when the command
# pipes into bash / sh. A script that is only read (cat, grep, sed -n, diff, shellcheck, git diff) stays unjudged.
runs_scripts() {
    grep -Eo '(^|[^A-Za-z0-9_.-])(bash|sh|source|\.)( +-[a-zA-Z]+)* +(\\"|'"'"')?[^ "'"'"';&|<>()-][^ "'"'"';&|<>()]*\.sh\b' <<<"$pathtext"
    grep -Eo '("command"[[:space:]]*:[[:space:]]*"|[;&|(]|\\n|(^|[^a-z-])(nohup|exec|time|xargs|timeout +[0-9]+[smh]?)) *(\\"|'"'"')?(\./|/|[A-Za-z]:)[^ "'"'"';&|<>()]*\.sh\b' <<<"$pathtext"
    if grep -Eq '\| *(bash|sh)( +-[a-zA-Z]+)* *($|[;&|)"\\])' <<<"$pathtext"; then
        grep -Eo '(/|[A-Za-z]:(/|\\\\))[^" ]+\.sh\b' <<<"$pathtext"
    fi
}
[ "$rules" = "$HOME/.claude/hooks/memory-guard.rules" ] && while IFS= read -r f; do
    f="${f#\\n}"
    [ -n "$f" ] || continue
    p="$(topath "$f")"
    case "$p" in /*) ;; *) p="$cwdp/$p" ;; esac
    [ -f "$p" ] && text="$text"$'\n'"$(cat "$p" 2>/dev/null)"
done < <(runs_scripts | grep -Eo '[^ "'"'"';&|<>()]+\.sh$' | sort -u)

# "@local " rules judge the text without the command quoted after `ssh [options] <host>` for the hosts in
# MEMORY_GUARD_REMOTE_HOSTS (an ERE without "/", e.g. "lab-[0-9]+"): machines whose services are their own, not this
# one's. Unset, @local rules judge the whole text. Never list localhost or an IP that may reach this machine.
# An unquoted remote command stays judged, which errs on the deny side.
localtext="$text"
hosts="${MEMORY_GUARD_REMOTE_HOSTS:-}"
[ -n "$hosts" ] && localtext="$(sed -E \
    -e 's/(^|[^A-Za-z0-9_-])ssh( +-[A-Za-z]( +[^ -][^ ]*)?)* +(root@)?('"$hosts"') +\\"([^"\\]|\\[^"])*\\"/\1ssh REMOTE/g' \
    -e "s/(^|[^A-Za-z0-9_-])ssh( +-[A-Za-z]( +[^ -][^ ]*)?)* +(root@)?($hosts) +'[^']*'/\1ssh REMOTE/g" \
    -e 's/(^|[^A-Za-z0-9_-])ssh( +-[A-Za-z]( +[^ -][^ ]*)?)* +(root@)?('"$hosts"') +"[^"]*"/\1ssh REMOTE/g' <<<"$text")"

# Fast path: one grep per rule costs seconds in Git Bash, and most calls match no rule. All regexes that judge the
# same text run in one grep (a newline between them means "or"), whatever their scope. Only "nothing matches, every
# regex is valid" (exit 1 each) is an answer; anything else goes to decide(), which finds the rule or the broken line.
nothing_matches() {
    local line scope scopes="" all="" cmds="" locals="" nl=$'\n'
    while IFS= read -r line || [ -n "$line" ]; do   # the last line may have no newline
        case "$line" in
            ''|'#'*) continue ;;
            '@cmd '*) line="${line#@cmd }"; scope="${line%% ;; *}"; line="${line#* ;; }"; cmds="$cmds$nl${line%% ;; *}" ;;
            '@local '*) line="${line#@local }"; scope="${line%% ;; *}"; line="${line#* ;; }"; locals="$locals$nl${line%% ;; *}" ;;
            '@'*) return 1 ;;
            *) scope="${line%% ;; *}"; line="${line#* ;; }"; all="$all$nl${line%% ;; *}" ;;
        esac
        [ "$scope" = "." ] || scopes="$scopes$nl$scope"
    done < "$rules"
    # a scope only has to be valid here: its rule's regex is judged above for every project
    if [ -n "$scopes" ]; then
        grep -Eq -- "${scopes#"$nl"}" <<<"$cwd" 2>/dev/null
        [ $? -le 1 ] || return 1
    fi
    none "$all" "$text" && none "$cmds" "$cmdtext" && none "$locals" "$localtext"
}
none() {   # none <newline + regexes> <text>: 0 when every regex is valid and none matches
    [ -n "$1" ] || return 0
    grep -Eq -- "${1#?}" <<<"$2" 2>/dev/null
    [ $? -eq 1 ]
}

# In a repo with its own GitHub account (agent.ghUser), a gh command typed directly would run with gh's active account.
# Judged by the session's folder: a gh aimed at another folder is not seen. gh auth / config / version pass.
bare_gh() {
    local re='("command"[[:space:]]*:[[:space:]]*"|[;&|(]|\\n)[[:space:]]*([A-Za-z_]+=[^ ]* +)*gh(\.exe)?( +(-R|--repo)[ =][^ ]+)* +(api|attestation|browse|cache|codespace|gist|issue|label|org|pr|project|release|repo|ruleset|run|search|secret|status|variable|workflow)([^a-z-]|$)'
    [ "$broken" = deny ] && [[ "$cmdtext" =~ $re ]] && git -C "$cwdp" config --local --get agent.ghUser >/dev/null 2>&1
}
GH_REASON='This repo sets its own GitHub account (git config --local agent.ghUser), and a gh command typed directly runs with the account that is active in gh. Run it as: bash ~/.claude/ops/git-identity.sh gh <repo> <the same arguments>'

if nothing_matches; then
    bare_gh && say deny "$GH_REASON"
    exit 0
fi

decide() {   # decide <deny|ask>: 0 and the first matching rule's reason; 1 when none
    # matches; 2 and the file line number of a rule whose regex grep -E rejects
    local want="$1" line scope re dec reason target n=0 rc
    while IFS= read -r line || [ -n "$line" ]; do
        n=$((n + 1))
        case "$line" in ''|'#'*) continue ;; esac
        # "@cmd " rules judge the command only, not the scripts it runs; "@local " rules, the text without
        # the commands sent to a remote host over ssh.
        case "$line" in
            '@cmd '*) line="${line#@cmd }"; target="$cmdtext" ;;
            '@local '*) line="${line#@local }"; target="$localtext" ;;
            '@'*) printf '%s' "$n"; return 2 ;;   # an unknown prefix would silently turn the rule off
            *) target="$text" ;;
        esac
        scope="${line%% ;; *}"; line="${line#* ;; }"
        re="${line%% ;; *}";    line="${line#* ;; }"
        dec="${line%% ;; *}";   reason="${line#* ;; }"
        [ "$dec" = "$want" ] || continue
        if [ "$scope" != "." ]; then
            grep -Eq -- "$scope" <<<"$cwd" 2>/dev/null; rc=$?
            [ "$rc" -eq 2 ] && { printf '%s' "$n"; return 2; }
            [ "$rc" -eq 0 ] || continue
        fi
        grep -Eq -- "$re" <<<"$target" 2>/dev/null; rc=$?
        [ "$rc" -eq 2 ] && { printf '%s' "$n"; return 2; }
        [ "$rc" -eq 0 ] && { printf '%s' "$reason"; return 0; }
    done < "$rules"
    return 1
}

dec=deny; reason="$(decide deny)"; rc=$?
[ "$rc" -eq 1 ] && bare_gh && say deny "$GH_REASON"
if [ "$rc" -eq 1 ]; then dec=ask; reason="$(decide ask)"; rc=$?; fi
case "$rc" in
    0) say "$dec" "$reason" ;;
    2) say "$broken" "line $reason of $rules has a regex that grep -E rejects or an unknown @ prefix, so that rule cannot be checked; every call it governs is stopped until the line is fixed." ;;
esac
exit 0
