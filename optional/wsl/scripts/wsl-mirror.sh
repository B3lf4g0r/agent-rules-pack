#!/usr/bin/env bash
# wsl-mirror.sh: runs INSIDE WSL, called by wsl-run.sh for a project listed in mirror-projects.txt.
# Usage: wsl-mirror.sh <src> <root> <out> <program> [args...]
#   <src>   the project on the Windows disk (/mnt/c/...), the only place where code is edited
#   <root>  the mirror root ('-' = $WSL_MIRROR_ROOT, else $HOME/mirror); the copy is <root>/c/...,
#           where the program runs (on ext4, much faster than /mnt/c)
#   <out>   the wrapper's --out file relative to <src> ('-' if none): written on Windows during the
#           run, so it is not reported as changed
# Arguments under <src> are pointed into the copy.
# Steps: wait for any other run on the same copy (flock); one-way sync src -> dst; run the program in
# dst; bring back storage/logs/, files created or changed under temp/ (never deletions, never over a
# newer Windows file) and changed composer/npm manifests and lock files; list any other file the run
# changed in dst, which the next sync overwrites. vendor/ and node_modules/ live only in dst; backups/
# and production .env files are never copied.
set -u
src="${1%/}"; root="$2"; outrel="$3"; shift 3
[ "$root" != - ] || root="${WSL_MIRROR_ROOT:-$HOME/mirror}"
dst="${root%/}${src#/mnt}"
args=()
for a in "$@"; do
    case "$a" in "$src") a="$dst" ;; "$src"/*) a="$dst${a:${#src}}" ;; esac
    args+=("$a")
done
set -- "${args[@]}"
excl=(--include=/.env.example --include=/.env.testing --exclude='/.env.*'
      --exclude=/.git/ --exclude=/vendor/ --exclude=/node_modules/ --exclude=/storage/logs/
      --exclude=/storage/framework/ --exclude='/bootstrap/cache/*.php' --exclude=/.phpunit.result.cache
      --exclude=/.idea/ --exclude=/public/build/ --exclude=/public/hot --exclude=/backups/)
back=(composer.json composer.lock package.json package-lock.json)

mkdir -p "$dst" || exit 2
exec 9>"$dst.lock" || exit 2
if ! flock -n 9; then
    echo "wsl-run: another run is using $dst; waiting for it" >&2
    flock 9 || exit 2
fi
rsync -a --delete --chmod=go-w "${excl[@]}" "$src/" "$dst/" || { echo "wsl-run: sync $src -> $dst failed" >&2; exit 2; }
[ -d "$dst/storage" ] && mkdir -p "$dst/storage/logs" "$dst/storage/framework/cache/data" \
    "$dst/storage/framework/sessions" "$dst/storage/framework/views" "$dst/storage/framework/testing"

prog="$1"
if [ "$prog" != composer ] && [ -f "$dst/composer.json" ] && [ ! -d "$dst/vendor" ]; then
    echo "wsl-run: $dst has no vendor/ yet; run: wsl-run.sh <project> composer install" >&2; exit 2
fi
if [ -f "$dst/package.json" ] && [ ! -d "$dst/node_modules" ]; then
    case "$prog ${2:-}" in npx\ *|node\ *|"npm run"|"npm test")
        echo "wsl-run: $dst has no node_modules/ yet; run: wsl-run.sh <project> npm ci" >&2; exit 2 ;;
    esac
fi

cd "$dst" || exit 2
sum() { [ -f "$1" ] && cksum < "$1"; }   # nothing for a missing file
was=()
for f in "${back[@]}"; do was+=("$(sum "$dst/$f")"); done
"$@" 9>&-
rc=$?

# Copy-backs use -rlt, not -a: /mnt/c cannot keep the copy's permissions, so -a would re-send every file.
[ -d "$dst/storage/logs" ] && [ -d "$src/storage" ] && rsync -rlt "$dst/storage/logs/" "$src/storage/logs/"
if [ -d "$dst/temp" ]; then
    tback="$(rsync -rlt --update --itemize-changes "$dst/temp/" "$src/temp/" | grep -v '^\.d')"
    [ -z "$tback" ] || { echo "wsl-run: copied back to the Windows project, under temp/:" >&2; printf '%s\n' "$tback" >&2; }
fi
# A manifest goes back only when the run changed it, and never over one edited on Windows during the run.
for i in "${!back[@]}"; do
    f="${back[$i]}"
    [ -f "$dst/$f" ] && [ "$(sum "$dst/$f")" != "${was[$i]}" ] && ! cmp -s "$dst/$f" "$src/$f" || continue
    if [ "$(sum "$src/$f")" = "${was[$i]}" ]; then
        cp "$dst/$f" "$src/$f" && echo "wsl-run: copied back $f to the Windows project" >&2
    else
        echo "wsl-run: CONFLICT: $f changed both in the run and on Windows; the Windows file was kept, the run's version is $dst/$f until the next run" >&2
    fi
done
changed=''
while IFS= read -r line; do
    case "$line" in .d*) continue ;; esac              # directory attributes only
    [ "${line#* }" = "$outrel" ] && continue           # the wrapper's own --out file
    changed+="$line"$'\n'
done < <(rsync -n -a --delete --chmod=go-w --itemize-changes "${excl[@]}" "$src/" "$dst/")
changed="${changed%$'\n'}"
if [ -n "$changed" ]; then
    echo "wsl-run: changed in the mirror, OVERWRITTEN at the next run (edit on Windows instead):" >&2
    printf '%s\n' "$changed" >&2
fi
exit "$rc"
