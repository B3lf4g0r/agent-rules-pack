#!/usr/bin/env bash
# wsl-run.sh: run one program inside WSL from Git Bash, as the normal WSL user.
# Usage:
#   bash <this folder>/wsl-run.sh [--direct] [--out <file>] <project-dir> <program> [args...]
#   <project-dir>  the project, as /c/... or C:/...; the program runs there (as /mnt/c/...).
#   <program>      php | composer | node | npm | npx | shellcheck | sh
#                  sh <script.sh> [args]: runs a script that sits inside <project-dir>.
#   --out <file>   a file inside <project-dir>: gets stdout+stderr and a last line "exit=<code>";
#                  the wrapper then prints only "exit=<code> out=<file>".
# Arguments written as /c/... or C:/... become /mnt/c/... . No root, no shell string:
# the call shows everything that runs, script paths included.
# Projects listed in mirror-projects.txt (next to this script) run in an ext4 copy instead:
# wsl-mirror.sh syncs /mnt/c/... to <mirror root>/c/..., runs there, brings back storage/logs/,
# files written under temp/ and changed composer/npm manifests, and lists other files the run
# changed in the copy; arguments under the project point into the copy.
#   --direct       skip the copy and run on /mnt/c: for a script that writes files git tracks
#                  (an import report, golden files), which the copy would lose.
# A project missing from mirror-projects.txt is refused unless --direct is given, so no slow
# /mnt/c run happens by accident.
# Environment: WSL_DISTRO (default Debian); WSL_MIRROR_ROOT (default $HOME/mirror inside WSL).
set -u
export MSYS_NO_PATHCONV=1
shopt -s nocasematch
die() { printf 'wsl-run: %s\n' "$1" >&2; exit 2; }
distro="${WSL_DISTRO:-Debian}"

to_linux() {    # /c/x, C:/x, C:\x -> /mnt/c/x ; anything else unchanged
    local p="${1//\\//}" d
    case "$p" in [A-Za-z]:/*) p="/${p:0:1}/${p:3}" ;; esac
    case "$p" in
        /[A-Za-z]/*) d="${p:1:1}"; printf '/mnt/%s/%s' "${d,,}" "${p:3}" ;;
        *) printf '%s' "$1" ;;
    esac
}
inside() {      # inside <path> <dir>: the resolved path sits under dir
    local f d
    f="$(cygpath -u "$1")"
    d="$(cd "$(dirname "$f")" 2>/dev/null && pwd)" || return 1
    case "$d/$(basename "$f")" in "$2"/*) return 0 ;; esac
    return 1
}

out=''; direct=''
while :; do
    case "${1:-}" in
        --out) [ $# -ge 2 ] || die '--out needs a file'; out="$2"; shift 2 ;;
        --direct) direct=1; shift ;;
        *) break ;;
    esac
done
[ $# -ge 2 ] || die 'usage: wsl-run.sh [--direct] [--out <file>] <project-dir> <program> [args...]'
proj="$(cd "$(cygpath -u "$1")" 2>/dev/null && pwd)" || die "no such directory: $1"
prog="$2"; shift 2
[ -z "$out" ] || inside "$out" "$proj" || die "--out must sit inside $proj"
ops="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mirror=''
# (not grep -ixF: Git for Windows' grep can abort on it)
[ -n "$direct" ] || [ ! -f "$ops/mirror-projects.txt" ] || while IFS= read -r l || [ -n "$l" ]; do
    l="${l%$'\r'}"
    [[ "$l" == "$proj" ]] && { mirror=1; break; }
done < "$ops/mirror-projects.txt"
[ -n "$direct$mirror" ] || die "$proj is not in $ops/mirror-projects.txt: add it there, or pass --direct to run on /mnt/c"

case "$prog" in
    php|composer|node|npm|npx|shellcheck) ;;
    sh)
        [ $# -ge 1 ] || die 'sh needs a script path'
        case "$1" in /*|[A-Za-z]:*) s="$1" ;; *) s="$proj/$1" ;; esac
        inside "$s" "$proj" || die "script must sit inside $proj: $1"
        case "$s" in *.sh) ;; *) die "not a .sh file: $1" ;; esac
        [ -f "$(cygpath -u "$s")" ] || die "no such script: $1"
        shift
        set -- "$s" "$@"
        prog=bash
        ;;
    *) die "program not allowed: $prog (php composer node npm npx shellcheck sh)" ;;
esac

lproj="$(to_linux "$proj")"
args=()
for a in "$@"; do args+=("$(to_linux "$a")"); done
if [ -n "$mirror" ]; then
    outrel=-
    [ -z "$out" ] || { o="$(cygpath -u "$out")"; o="$(cd "$(dirname "$o")" && pwd)/$(basename "$o")"; outrel="${o#"$proj"/}"; }
    # The mirror root is resolved inside WSL ('-' = $HOME/mirror there).
    run=(wsl.exe -d "$distro" -e bash -l "$(to_linux "$ops")/wsl-mirror.sh" "$lproj" "${WSL_MIRROR_ROOT:--}" "$outrel" "$prog" "${args[@]}")
else
    # The single-quoted string is expanded by bash inside WSL, with the project and program as $1, $@.
    # shellcheck disable=SC2016
    run=(wsl.exe -d "$distro" -e bash -lc 'cd -- "$1" || exit 2; shift; exec "$@"' wsl-run "$lproj" "$prog" "${args[@]}")
fi

if [ -n "$out" ]; then
    "${run[@]}" > "$out" 2>&1
    rc=$?
    printf 'exit=%s\n' "$rc" >> "$out"
    printf 'exit=%s out=%s\n' "$rc" "$out"
    exit "$rc"
fi
exec "${run[@]}"
