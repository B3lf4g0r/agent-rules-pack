# Report template

Write `review.md` in the user's language, headings included; code, paths and tool names stay as they are. The reader is
the colleague who built the project. Write about the code, never about the person: "the query takes the value as it
comes", not "you forgot to escape". Drop the `<!-- -->` notes and any section marked optional that does not apply.

```markdown
# Review: <project>
<date> · <source, without a login> · commit <hash> (<date>)<, with uncommitted changes in N files>, or archive <name>, SHA-256 <hash>

## In short
<Half a page at most: what the project does, the general impression.>
Fix first:
1. <the problem and its effect> (P1)
<!-- 3 to 5 items; fewer when fewer matter -->

## Since the review of <date>
<!-- only on a repeated review -->
| Problem | State | Checked at |
|---|---|---|
| <title in the earlier report> | solved / still there / new / not checked now | file:line |

## Context
<Stack, versions, size, what is in the review and what is not.>

## Problems
| No. | Severity | Area | File:line | Effort |
|---|---|---|---|---|
| P1 | critical / high / medium / low | security / code / performance / configuration | app/X.php:42 | S / M / L |

Effort: S = under an hour, M = up to a day, L = more than a day.

### P1. <title>
**What happens:** …
**How it is reached:** <route or call> → <file:line> → <effect>
**Proposed fix:** <with a code example when it helps>
**Second check:** confirmed, <what decided it>
<!-- "Second check" only for critical and high -->

## Done well
- <something concrete, with file:line>

## Limits of this review
| Check | State | Reason |
|---|---|---|
| semgrep | not run | not installed |

Not read: <folders, files>. Could not be checked: <for example the git history>.
To look into: <findings the second check left unclear, with file:line and what is missing>
```

Severity:
- **critical**: anyone, or any signed-in user, can read or change what they must not, or data is lost, on a path that works today.
- **high**: the same under a condition that is likely to occur, or a main function that gives wrong results.
- **medium**: a fault with a limited effect, or one that needs an unusual condition.
- **low**: costs time later, harms nobody now.
