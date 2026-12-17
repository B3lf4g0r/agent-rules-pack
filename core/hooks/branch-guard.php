<?php
// PreToolUse guard (Edit|Write|NotebookEdit): refuses a file change inside a git repo whose checked-out branch is
// main / master. Rule "every change on its own branch" (CLAUDE.md, Version control); the git pre-commit hook only
// stops the commit, so edits could start on main before anyone branches.
// Usage in a repo's .claude/settings.local.json: php "<hooks folder>/branch-guard.php" "<absolute path of the repo>"

$repo = rtrim(str_replace('\\', '/', $argv[1] ?? ''), '/');
$input = json_decode((string) stream_get_contents(STDIN), true);
$path = str_replace('\\', '/', (string) ($input['tool_input']['file_path'] ?? $input['tool_input']['notebook_path'] ?? ''));

if ($repo === '' || $path === '' || stripos($path, $repo.'/') !== 0) {
    exit(0);
}
// files git does not track for this rule: the tool's own folders
$relative = substr($path, strlen($repo) + 1);
if (preg_match('#^(\.claude|\.superpowers|temp)/#i', $relative)) {
    exit(0);
}

$branch = trim((string) shell_exec('git -C '.escapeshellarg($repo).' branch --show-current 2>&1'));
if (! in_array($branch, ['main', 'master'], true)) {
    exit(0);
}

echo json_encode([
    'hookSpecificOutput' => [
        'hookEventName' => 'PreToolUse',
        'permissionDecision' => 'deny',
        'permissionDecisionReason' => "{$repo} is on '{$branch}'. Every change goes on its own branch: run "
            ."`git -C {$repo} switch -c <type>/<topic>` first, then repeat this edit (CLAUDE.md, Version control).",
    ],
]);
