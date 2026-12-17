#!/usr/bin/env bash
# PreToolUse hook (Bash|PowerShell), every project: force a permission prompt
# for commands that act outside the task: stopping/starting system services,
# containers, root in WSL. It also
# reads the *.sh scripts a command runs, since that is where such actions hide
# (`wsl -u root -- bash /mnt/c/.../run.sh`). Silent (exit 0, no output) for
# everything else.
#  - a script is read only when the command runs it (bash / sh / source / . <path>, ./x.sh, a path at the
#    head of a command), not when it is only read (cat, grep, sed -n, diff, shellcheck);
#  - root in WSL asks unless every command it runs only reads (ls, cat, df, du, journalctl, systemctl
#    status, machinectl list / status, ...), also inside sh -c "...";
#  - the action words are matched as commands (systemctl <verb>, machinectl <verb>), not anywhere in the line.
in="$(cat)"
cmd="$(grep -Eo '"command"[[:space:]]*:[[:space:]]*"([^"\\]|\\.)*"' <<<"$in" | head -n 1)"
[ -n "$cmd" ] || cmd="$in"
cwd="$(printf '%s' "$in" | sed -n 's/.*"cwd"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"

act='(^|[^a-z-])systemctl([^;&|"\\]*[ ])?(stop|start|restart|reload|try-restart|reload-or-restart|kill|disable|enable|mask|unmask|isolate|daemon-reload|edit|set-property|reboot|poweroff|halt)( |$|[;&|"\\])|(^|[^a-z-])service +[A-Za-z0-9_.@-]+ +(stop|start|restart|reload)|systemd-nspawn|(^|[^a-z-])machinectl([^;&|"\\]*[ ])?(start|stop|poweroff|reboot|terminate|kill|remove|clone|rename|import-[a-z]+|pull-[a-z]+|shell|login|enable|disable|copy-to|bind)( |$|[;&|"\\])'
root='(^|[^a-z-])wsl(\.exe)?([^;&|"]*[ ])?(-u|--user) +root'

topath() {   # Git Bash path of a script path as written (/mnt/c/..., C:/..., C:\\..., relative)
    local p="${1//\\\\//}"
    case "$p" in
        /mnt/[a-z]/*) p="/${p:5:1}/${p:7}" ;;
        [A-Za-z]:/*) p="/$(tr 'A-Z' 'a-z' <<<"${p:0:1}")/${p:3}" ;;
        /*) ;;
        *) p="$(topath "$cwd")/$p" ;;
    esac
    printf '%s' "$p"
}

# root_readonly: 0 when everything after "wsl ... -u root" only reads.
root_readonly() {
    local rest seg w
    rest="$(sed -E 's/^.*(-u|--user) +root//' <<<"$cmd")"
    rest="${rest%\"}"
    # options before the command (-d Debian, --cd x, --, -e)
    rest="$(sed -E 's/^( +(-d|--distribution|--cd) +[^ ]+| +(--|-e|--exec))*//' <<<"$rest")"
    # sh -c "..." / bash -lc '...': judge the inner text
    rest="$(sed -E "s/^ *(bash|sh)( +-[a-z]+)* +-l?c +(\\\\\"|')//; s/(\\\\\"|')( *[0-9]?>[^ ]*)* *\$//" <<<"$rest")"
    # anything that runs other code or writes is not read-only
    grep -Eq '\$\(|`|(^|[^0-9&])>>?[^&]|[^2]>[^&]| -exec(dir)? | -delete| -fprint' <<<"$rest" && return 1
    rest="${rest//\\n/;}"
    while IFS= read -r seg; do
        seg="$(sed -E 's/^ +//; s/^(sudo|nice|ionice|timeout +[0-9]+[smh]?|MSYS_NO_PATHCONV=1) +//' <<<"$seg")"
        [ -n "$seg" ] || continue
        w="${seg%% *}"
        case "$w" in
            ls|cat|df|du|stat|head|tail|grep|egrep|zgrep|zcat|wc|id|whoami|uname|ps|pgrep|ss|find|test|'['|echo|printf|date|uptime|free|file|readlink|realpath|getent|sort|uniq|cut|tr|awk|journalctl|true|lsblk|findmnt|mount|ip|nft|dpkg|apt-cache|lsof|tree|md5sum|sha256sum|diff|basename|dirname|hostname|env|printenv|which|type|command|nproc|lscpu|sed) ;;
            systemctl) grep -Eq '^systemctl( +-[^ ]+)* +(status|show|is-active|is-enabled|is-failed|list-units|list-unit-files|list-timers|list-sockets|list-dependencies|cat)( |$)' <<<"$seg" || return 1 ;;
            machinectl) grep -Eq '^machinectl( +-[^ ]+)* +(list|list-images|status|show|show-image|image-status)( |$)' <<<"$seg" || return 1 ;;
            crontab) grep -Eq '^crontab( +-u +[^ ]+)? +-l( |$)' <<<"$seg" || return 1 ;;
            apt) grep -Eq '^apt +(list|policy|show|search)( |$)' <<<"$seg" || return 1 ;;
            *) return 1 ;;
        esac
        case "$w" in
            sed) grep -Eq '^sed +-n ' <<<"$seg" || return 1 ;;
            mount) [ "$seg" = mount ] || return 1 ;;
            ip) grep -Eq '^ip +(-[a-z0-9]+ +)*(a|addr|address|r|route|l|link|n|neigh)( +show)?( |$)' <<<"$seg" && ! grep -Eq ' (add|del|delete|set|flush|replace|change) ' <<<"$seg" || return 1 ;;
            nft) grep -Eq '^nft +(-[a-z]+ +)*list ' <<<"$seg" || return 1 ;;
            dpkg) grep -Eq '^dpkg +(-l|-s|-L|--list|--status|--listfiles)( |$)' <<<"$seg" || return 1 ;;
            env) [ "$seg" = env ] || return 1 ;;
        esac
    done < <(sed -E 's/(&&|\|\||;|\|)/\n/g' <<<"$rest")
    return 0
}

# scripts the command runs (same reading as memory-guard.sh)
runs_scripts() {
    grep -Eo '(^|[^A-Za-z0-9_.-])(bash|sh|source|\.)( +-[a-zA-Z]+)* +(\\"|'"'"')?[^ "'"'"';&|<>()-][^ "'"'"';&|<>()]*\.sh\b' <<<"$cmd"
    grep -Eo '("command"[[:space:]]*:[[:space:]]*"|[;&|(]|\\n|(^|[^a-z-])(nohup|exec|time|xargs|timeout +[0-9]+[smh]?)) *(\\"|'"'"')?(\./|/|[A-Za-z]:)[^ "'"'"';&|<>()]*\.sh\b' <<<"$cmd"
}

hit=""
if grep -Eq "$act" <<<"$cmd"; then
    hit="the command"
elif grep -Eq "$root" <<<"$cmd" && ! root_readonly; then
    hit="the command: root in WSL"
else
    while IFS= read -r f; do
        f="${f#\\n}"
        [ -n "$f" ] || continue
        p="$(topath "$f")"
        if [ -f "$p" ] && grep -Eq "$act|$root" "$p" 2>/dev/null; then
            hit="$f"
            break
        fi
    done < <(runs_scripts | grep -Eo '[^ "'"'"';&|<>()]+\.sh$' | sort -u)
fi

[ -z "$hit" ] && exit 0
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"Touches services, containers or root in WSL (%s). Ask the user for consent every time."}}\n' "$hit"
