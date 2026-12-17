<?php
// Decision lookup, every project: decisions already taken get re-decided when nothing puts them in front of the
// model at the moment it answers. Two modes, one search over the project's decision sources:
//
//   php decision-lookup.php prompt   UserPromptSubmit: the specific terms of the user's prompt are searched in the
//                                    sources; the best lines go to the model as additionalContext.
//   php decision-lookup.php stop     Stop: the model's last reply is scanned for a question (a sentence with "?")
//                                    that hands the user a decision ("your decision", "a or b?", "open", …); the terms
//                                    around it are searched the same way, and a strong match blocks the stop once, so
//                                    the model checks the recorded decision before sending the question.
//
// Sources: <project>/.claude/decision-sources.json, {"sources": ["docs/decisions.md", "docs/adr/*.md"]}, paths
// relative to the project root (the hook input's cwd), globs allowed. Without that file, DEFAULT_SOURCES where they
// exist. No source → silent.
// Never fails the session: any error → exit 0, no output. Silent when nothing matches.

declare(strict_types=1);

const MAX_CHARS = 300;
// pattern => weight: a decision record counts more than a status file that mentions the same words
const DEFAULT_SOURCES = ['docs/decisions.md' => 2.0, 'decisions.md' => 2.0, 'docs/decisions/*.md' => 2.0,
    'docs/adr/*.md' => 2.0, 'docs/STATUS.md' => 0.8, 'AGENTS.md' => 0.8];

try {
    $mode = $argv[1] ?? 'prompt';
    $input = json_decode((string) stream_get_contents(STDIN), true);
    if (! is_array($input)) {
        exit(0);
    }
    $root = rtrim(str_replace('\\', '/', (string) ($input['cwd'] ?? '')), '/');
    $sources = $root === '' ? [] : sources($root);
    if ($sources === []) {
        exit(0);
    }

    if ($mode === 'stop') {
        stopMode($input, $root, $sources);
    } else {
        promptMode((string) ($input['prompt'] ?? ''), $root, $sources);
    }
} catch (Throwable) {
    // never block the session on an error of this script
}
exit(0);

/** @return array<string, float> existing source files => weight */
function sources(string $root): array
{
    $patterns = DEFAULT_SOURCES;
    $config = $root.'/.claude/decision-sources.json';
    if (is_file($config)) {
        $list = json_decode((string) file_get_contents($config), true)['sources'] ?? null;
        $patterns = is_array($list) ? array_fill_keys(array_map('strval', $list), 1.0) : [];
    }
    $files = [];
    foreach ($patterns as $pattern => $weight) {
        foreach (glob($root.'/'.ltrim(str_replace('\\', '/', $pattern), '/')) ?: [] as $f) {
            if (is_file($f) && ! isset($files[$f])) {
                $files[$f] = $weight;
            }
        }
    }

    return $files;
}

/** @param array<string, float> $sources */
function promptMode(string $prompt, string $root, array $sources): void
{
    // system notifications (a background task finished, a subagent's hand-back) arrive as prompts too: they are not
    // the user's words and their ids / paths only produce noise
    $head = ltrim($prompt);
    if (str_starts_with($head, '<task-notification') || str_starts_with($head, '<system-reminder')
        || str_contains($prompt, '[Subagent hand-back]') || str_contains($prompt, '[SYSTEM NOTIFICATION')) {
        return;
    }
    $words = terms($prompt);
    $hits = search($words, $sources, 8, false);
    if ($hits === []) {
        return;
    }
    $context = 'Recorded decisions / notes matching this prompt (terms: '.implode(', ', $words).'). '
        ."Read the cited place before deciding or calling anything open; quote it (file:line) when it settles the question.\n"
        .render($hits, $root);
    echo json_encode(['hookSpecificOutput' => ['hookEventName' => 'UserPromptSubmit', 'additionalContext' => $context]],
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/**
 * @param array<string, mixed> $input
 * @param array<string, float> $sources
 */
function stopMode(array $input, string $root, array $sources): void
{
    if (! empty($input['stop_hook_active'])) {
        return; // blocked once already: let the reply go
    }
    $text = (string) ($input['last_assistant_message'] ?? '') ?: lastAssistantText((string) ($input['transcript_path'] ?? ''));
    if ($text === '') {
        return;
    }

    // the sentences that hand the user a decision, with the sentence before each (the subject is often there)
    $triggers = '/decizia ta|e decizia ta|trebuie decis|de decis|ramane deschis|este deschis|e deschis|nu e decis|'
        .'nu s-a decis|alegi|alege(?:ti)? |preferi|ce varianta|care varianta|varianta \(?[ab]\)?|\(a\) sau \(b\)|'
        .'your decision|your call|to be decided|not decided|still open|open question|which option|do you prefer|'
        .'would you rather|option [ab]\b/';
    $sentences = preg_split('/(?<=[.?!:])\s+|\n+/', $text) ?: [];
    $picked = [];
    foreach ($sentences as $i => $s) {
        // only a real question hands over a decision; a statement ("point X is open") does not
        if (str_contains($s, '?') && preg_match($triggers, fold($s))) {
            $picked[] = ($sentences[$i - 1] ?? '').' '.$s;
        }
    }
    if ($picked === []) {
        return;
    }

    $words = terms(implode(' ', $picked));
    $hits = search($words, $sources, 8, true);
    if ($hits === []) {
        return;
    }
    $reason = 'Before handing the user this decision, check the record: these recorded decisions / notes match the '
        .'terms of your question ('.implode(', ', $words).'). Read the cited places. If one settles '
        ."it, answer with it (quote file:line) instead of asking; if none applies, say so in one line and keep the question.\n"
        .render($hits, $root);
    echo json_encode(['decision' => 'block', 'reason' => $reason], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/**
 * @param  list<string>  $words
 * @param  array<string, float>  $sources
 * @return list<array{score: float, file: string, line: int, text: string}>
 */
function search(array $words, array $sources, int $max, bool $strict): array
{
    if ($words === []) {
        return [];
    }
    $lines = [];
    foreach ($sources as $file => $weight) {
        $lines[$file] = file($file, FILE_IGNORE_NEW_LINES) ?: [];
    }

    // rarity weight per word, over all source lines: a rare word counts more than a common one, none is dropped (a
    // cut-off would drop the one specific word the decision was recorded under)
    $corpus = array_map('fold', array_merge(...array_values($lines)));
    $weightOf = [];
    foreach ($words as $w) {
        $freq = count(array_filter($corpus, fn ($l) => str_contains($l, $w)));
        $weightOf[$w] = 1 + log(1 + count($corpus) / (1 + $freq));
    }
    // the stop check blocks a reply: it wants two words even when only a few terms were found
    $needed = $strict || count($words) >= 2 ? 2 : 1;

    $hits = [];
    foreach ($sources as $file => $weight) {
        foreach ($lines[$file] as $i => $line) {
            $folded = fold($line);
            $matched = 0;
            $wordScore = 0.0;
            foreach ($words as $w) {
                if (str_contains($folded, $w)) {
                    $matched++;
                    $wordScore += $weightOf[$w];
                }
            }
            // in prompt mode a single rare word is enough; the stop check keeps two, since it blocks a reply
            $rareAlone = ! $strict && $matched === 1 && $wordScore >= 5.0;
            if ($matched < $needed && ! $rareAlone) {
                continue;
            }
            $hits[] = ['score' => $wordScore * $weight, 'file' => $file, 'line' => $i + 1, 'text' => trim($line)];
        }
    }
    usort($hits, fn ($a, $b) => $b['score'] <=> $a['score'] ?: strcmp($a['file'], $b['file']) ?: $a['line'] <=> $b['line']);

    return array_slice($hits, 0, $max);
}

/** @param list<array{file: string, line: int, text: string}> $hits */
function render(array $hits, string $root): string
{
    $out = [];
    foreach ($hits as $h) {
        $text = mb_strlen($h['text']) > MAX_CHARS ? mb_substr($h['text'], 0, MAX_CHARS).'…' : $h['text'];
        $file = str_starts_with($h['file'], $root.'/') ? substr($h['file'], strlen($root) + 1) : $h['file'];
        $out[] = '- '.$file.':'.$h['line'].' — '.$text;
    }

    return implode("\n", $out);
}

/** The text of the model's last reply, from the session transcript (JSONL). */
function lastAssistantText(string $path): string
{
    if ($path === '' || ! is_file($path)) {
        return '';
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES) ?: [];
    $texts = [];
    for ($i = count($lines) - 1; $i >= 0 && $i >= count($lines) - 400; $i--) {
        $j = json_decode($lines[$i], true);
        if (! is_array($j)) {
            continue;
        }
        $content = $j['message']['content'] ?? null;
        if (($j['type'] ?? '') === 'user') {
            // a real prompt (not a tool result) ends the reply
            $isPrompt = is_string($content) || (is_array($content) && ! array_filter($content, fn ($c) => ($c['type'] ?? '') === 'tool_result'));
            if ($isPrompt) {
                break;
            }
            continue;
        }
        if (($j['type'] ?? '') === 'assistant' && is_array($content)) {
            foreach (array_reverse($content) as $c) {
                if (($c['type'] ?? '') === 'text') {
                    array_unshift($texts, (string) $c['text']);
                }
            }
            if ($texts !== []) {
                break; // the last text block of the reply is the one the user reads
            }
        }
    }

    return implode("\n", $texts);
}

/** @return list<string> the specific words of a text, folded */
function terms(string $text): array
{
    $stop = array_flip(explode(' ', 'acum asta aceasta acest acesta acele acolo adica altfel atunci avem aveai aveti '
        .'bine buna care caut cauta cand ceva chiar cine cum daca dar deci deja despre dintre doar dupa este esti '
        .'facem faci face facut fara fiecare foarte inca intre lucru mai mult multe nimic noastre nostru nu ori orice '
        .'pana pentru poate poti prin putem sa sau sunt suntem toate totul trebuie tu vad vedem vezi voi vrei '
        .'about after again also because before being could does doing done from have here into just like make more '
        .'only other should some still than that their them then there these they this those very what when where '
        .'which while with would your plan planul faza task taskul inainte inapoi ramas mergem hai trece treci scrie '
        .'scrii pune pui spune spui pornesti porneste continua continuam decizia decis deschis alegi alege preferi '
        .'varianta variante option options decision decided prefer rather question intrebare aplicatia aplicatiei '
        .'pentru proprietar owner'));

    $words = [];
    foreach (preg_split('/[^a-z0-9_.-]+/', fold($text)) ?: [] as $w) {
        $w = trim($w, '.-_');
        if (strlen($w) < 5 || isset($stop[$w]) || ctype_digit($w)) {
            continue;
        }
        $words[$w] = true;
    }

    return array_slice(array_keys($words), 0, 10);
}

function fold(string $s): string
{
    return strtolower(strtr($s, ['ă' => 'a', 'â' => 'a', 'î' => 'i', 'ș' => 's', 'ş' => 's', 'ț' => 't', 'ţ' => 't',
        'Ă' => 'a', 'Â' => 'a', 'Î' => 'i', 'Ș' => 's', 'Ş' => 's', 'Ț' => 't', 'Ţ' => 't']));
}
