#!/usr/bin/env bash
# SessionStart hook, every project: seed this project's memory with the global
# rules kept in ~/.claude/memory-templates/, so a new project has them from its
# first session and an old one picks up rules added later.
#
#   memory-templates/<name>.md     a memory file, copied when the project lacks it
#                                  and overwritten when the project's copy differs
#                                  (the template is the authority; an edit made only
#                                  in a project's copy is lost: edit the template)
#   memory-templates/index-lines.txt  "<name>.md|<MEMORY.md line>": the project's
#                                  MEMORY.md line of that file is replaced by it,
#                                  or appended when there is none
#
# The project's memory dir is found from transcript_path in the hook input
# (~/.claude/projects/<project>/<session>.jsonl -> <project>/memory). It also
# prints the rules as additionalContext, so they are in the session's context
# from the first message, not only on disk. Never fails the session: any error
# leaves things as they are.
set -u
in="$(cat)"
tpl="$HOME/.claude/memory-templates"
[ -d "$tpl" ] || exit 0

tp="$(printf '%s' "$in" | sed -n 's/.*"transcript_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
[ -n "$tp" ] || exit 0
tp="${tp//\\\\/\\}"                       # JSON-escaped backslashes -> single
command -v cygpath >/dev/null 2>&1 && tp="$(cygpath -u "$tp" 2>/dev/null || printf '%s' "$tp")"
proj="$(dirname "$tp")"
case "$proj" in */.claude/projects/*) ;; *) exit 0 ;; esac
mem="$proj/memory"

seeded=""
updated=""
mkdir -p "$mem" 2>/dev/null || exit 0
# an unfinished last line would be glued to the first appended one, and lost when that one is next replaced
if [ -s "$mem/MEMORY.md" ] && [ -n "$(tail -c 1 "$mem/MEMORY.md")" ]; then
    printf '\n' >> "$mem/MEMORY.md"
fi
for f in "$tpl"/*.md; do
    [ -f "$f" ] || continue
    name="$(basename "$f")"
    if [ ! -e "$mem/$name" ]; then
        cp "$f" "$mem/$name" 2>/dev/null || continue
        seeded="$seeded $name"
    elif ! cmp -s "$f" "$mem/$name"; then
        cp "$f" "$mem/$name" 2>/dev/null || continue
        updated="$updated $name"
    fi
    line="$(grep -F "$name|" "$tpl/index-lines.txt" 2>/dev/null | head -n 1 | cut -d'|' -f2-)"
    [ -n "$line" ] || line="- [$name]($name)"
    if ! grep -qF "]($name)" "$mem/MEMORY.md" 2>/dev/null; then
        printf '%s\n' "$line" >> "$mem/MEMORY.md"
    elif ! grep -qxF -- "$line" "$mem/MEMORY.md"; then
        # the first index line linking to the note becomes the template's line;
        # values through ENVIRON, not awk -v (which would expand backslashes)
        tmp="$mem/.MEMORY.md.seed.$$"
        if L="$line" N="]($name)" awk 'BEGIN { done = 0 } { if (!done && index($0, ENVIRON["N"])) { print ENVIRON["L"]; done = 1 } else print }' "$mem/MEMORY.md" > "$tmp" 2>/dev/null; then
            mv "$tmp" "$mem/MEMORY.md" 2>/dev/null || rm -f "$tmp"
        else
            rm -f "$tmp"
        fi
    fi
done

ctx="Global rules (every project): tests that need their own services (database, web server, PHP-FPM, Redis, sshd) run in a container with its OWN network, never against or by stopping the shared local services; never stop, restart or reconfigure a shared service for a test (other projects use them); before a long run, check whether CI already runs the suite and run it there once. Details: CLAUDE.md, section Testing."
[ -n "$seeded" ] && ctx="$ctx (Seeded into this project's memory now:$seeded.)"
[ -n "$updated" ] && ctx="$ctx (Updated from the templates now:$updated.)"
ctx="${ctx//\"/\\\"}"
printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' "$ctx"
exit 0
