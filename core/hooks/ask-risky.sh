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
    local rest inner seg w arg='(\\"([^"\\]|\\[^"])*\\"|'"'[^']*'"'|[^ ]+)' addr='([0-9$]+|/[^/]*/)'
    # a second "-u root" would hide the command before it from the greedy cut below
    [ "$(grep -Eo -- '(-u|--user) +root' <<<"$cmd" | wc -l)" -eq 1 ] || return 1
    rest="$(sed -E 's/^.*(-u|--user) +root//' <<<"$cmd")"
    rest="${rest%\"}"
    # options before the command (-d Debian, --cd x, --, -e)
    rest="$(sed -E 's/^( +(-d|--distribution|--cd) +[^ ]+| +(--|-e|--exec))*//' <<<"$rest")"
    # sh -c "..." / bash -lc '...': judge the inner text
    inner="$(sed -E "s/^ *(bash|sh)( +-[a-z]+)* +-l?c +(\\\\\"|')//" <<<"$rest")"
    [ "$inner" = "$rest" ] || rest="$(sed -E "s/(\\\\\"|')( *[0-9]?>[^ ]*)* *\$//" <<<"$inner")"
    # no command: a root shell that reads its commands from stdin
    [ -n "${rest// /}" ] || return 1
    # redirects that write nothing; any other one writes
    rest="$(sed -E 's/[0-9]?>(&[0-9]| *\/dev\/null)( |$|[;&|\\"'"'"'])/\2/g' <<<"$rest")"
    # anything that runs other code or writes is not read-only (a quoted option would pass the checks below unseen)
    grep -Eq '\$\(|`|>|<\(| (\\"|'"'"')-| -(exec|ok|delete|fprint|fls)' <<<"$rest" && return 1
    rest="${rest//\\n/;}"
    while IFS= read -r seg; do
        seg="$(sed -E 's/^ +//; s/^(sudo|nice|ionice|timeout +[0-9]+[smh]?|MSYS_NO_PATHCONV=1) +//' <<<"$seg")"
        [ -n "$seg" ] || continue
        w="${seg%% *}"
        case "$w" in
            ls|cat|df|du|stat|head|tail|grep|egrep|zgrep|zcat|wc|id|whoami|uname|ps|pgrep|ss|find|test|'['|echo|printf|date|uptime|free|file|readlink|realpath|getent|sort|uniq|cut|tr|journalctl|true|lsblk|findmnt|mount|ip|nft|dpkg|apt-cache|lsof|tree|md5sum|sha256sum|diff|basename|dirname|hostname|env|printenv|which|type|command|nproc|lscpu|sed) ;;
            systemctl) grep -Eq '^systemctl( +-[^ ]+)* +(status|show|is-active|is-enabled|is-failed|list-units|list-unit-files|list-timers|list-sockets|list-dependencies|cat)( |$)' <<<"$seg" || return 1 ;;
            machinectl) grep -Eq '^machinectl( +-[^ ]+)* +(list|list-images|status|show|show-image|image-status)( |$)' <<<"$seg" || return 1 ;;
            crontab) grep -Eq '^crontab( +-u +[^ ]+)? +-l( |$)' <<<"$seg" || return 1 ;;
            apt) grep -Eq '^apt +(list|policy|show|search)( |$)' <<<"$seg" || return 1 ;;
            *) return 1 ;;
        esac
        case "$w" in
            # allowed forms, where a plain argument can already write (date 0101..., hostname <name>, sed's w and e)
            sed) grep -Eq "^sed +-n( +-[Er])? +(\\\\\"|')?($addr(,$addr)?)?p(\\\\\"|')?( +[^- ][^ ]*)* *\$" <<<"$seg" || return 1 ;;
            date) grep -Eq "^date( +(-u|--utc|-R|-I[a-z]*|(-d|-r) +$arg|--(date|reference)=$arg|\\+$arg|'\\+[^']*'|\\\\\"\\+[^\"]*\\\\\"))* *\$" <<<"$seg" || return 1 ;;
            hostname) grep -Eq '^hostname( +(-[AadfiIsy]+|--(fqdn|long|short|domain|ip-address|all-ip-addresses)))* *$' <<<"$seg" || return 1 ;;
            uniq) grep -Eq '^uniq( +-[^ ]+)*( +[^- ][^ ]*)? *$' <<<"$seg" || return 1 ;;
            ip) grep -Eq '^ip( +-(4|6|s|d|o|h|j|p|br|brief|c|color|json|stats|details))* +(a|addr|address|r|route|l|link|n|neigh|rule)( +(show|list|ls|get)( +[^ ]+)*)? *$' <<<"$seg" || return 1 ;;
            command) grep -Eq '^command +-[vV] ' <<<"$seg" || return 1 ;;
            mount) [ "$seg" = mount ] || return 1 ;;
            # options that write, delete or run a program (long ones also shortened, as getopt accepts them)
            sort) grep -Eq ' (-[^- ]*o|--(o|co))' <<<"$seg" && return 1 ;;
            tree) grep -Eq ' -[^- ]*o' <<<"$seg" && return 1 ;;
            file) grep -Eq ' (-[^- ]*C|--co)' <<<"$seg" && return 1 ;;
            ss) grep -Eq ' (-[^- ]*K|--k)' <<<"$seg" && return 1 ;;
            journalctl) grep -Eq ' --(vac|rot|fl|sync|rel|sm|up|set|cursor-f)' <<<"$seg" && return 1 ;;
            nft) grep -Eq '^nft +(-[a-z]+ +)*list ' <<<"$seg" || return 1 ;;
            dpkg) grep -Eq '^dpkg +(-l|-s|-L|--list|--status|--listfiles)( |$)' <<<"$seg" || return 1 ;;
            env) [ "$seg" = env ] || return 1 ;;
        esac
    done < <(sed -E 's/(&&|\|\||;|\||&)/\n/g' <<<"$rest")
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
