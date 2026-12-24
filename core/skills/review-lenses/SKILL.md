---
name: review-lenses
description: Stack check lists for reviewing a diff that touches PHP/Laravel, WordPress or Vue/Inertia code, plus error-handling and test-coverage checks for any diff. Use when reviewing a diff, branch or PR, before writing findings. Read-only; changes nothing.
---

# Review lenses

Check lists to apply on top of a normal review. Only the lenses whose files appear in the diff apply. A check item is a
finding only when you can show the path in the code that makes it true (file:line and the caller or input that reaches
it); "this could be X" without that path is not a finding. Lint and format are covered by Pint, Larastan and vue-tsc:
do not repeat what they catch. Run no tool here; if a check needs a command, name it for the user.

Sources: adapted from ECC (github.com/affaan-m/ECC) `agents/silent-failure-hunter.md`, `agents/pr-test-analyzer.md`,
`agents/php-reviewer.md`, `skills/laravel-security/SKILL.md`, `agents/vue-reviewer.md`. Items marked (local) are not
from ECC; they were added for a Laravel / Inertia / Vue stack.

## Any diff: errors and tests

Silent failures:
- Empty or log-only `catch` (`catch (\Throwable $e) {}`, `.catch(() => {})`), or an error turned into `null` / `[]` /
  `false` with no trace of why.
- A fallback default that hides a real failure (a missing config value, a failed API call shown as "no results").
- A rethrow that loses the original exception (`throw new Exception('failed')` without `previous`).
- An async call not awaited, or a rejected promise nobody handles.
- Network, file or DB work with no timeout or error path; multi-step writes with no transaction or rollback
  (`DB::transaction` missing around two or more dependent writes).
- A log line with no context to find the cause later (no id, no input), or the wrong level.

Tests for the changed behaviour:
- Each changed behaviour has a test that would fail if the change were reverted; name the behaviours that have none.
- The error path and the edge cases the change adds (empty, missing, duplicate, second run) are tested, not only the
  happy path.
- Assertions check outcomes (database rows, response body, status), not only "no exception".
- Flaky patterns: real time or `now()` without freezing, ordering assumed without `orderBy`, shared state between tests,
  sleeps.

## Lens: PHP / Laravel (diff touches `*.php`)

Security:
- Raw SQL with interpolated input: `DB::raw`, `whereRaw`, `selectRaw`, `orderByRaw` with a variable not bound.
- Mass assignment: `$guarded = []`, `create($request->all())`, `fill($request->input())`; should be
  `$request->validated()` with `$fillable`.
- A controller action or route with no FormRequest / `validate()`; a validated array then mixed with raw input.
- Authorization: a new route or action with no policy / `Gate` / `authorize()` check, or a check on the wrong model;
  route model binding that loads a record of another tenant or user. (local: multi-tenant projects: every query on a
  tenant-owned model is scoped; `withoutGlobalScope` needs a reason.)
- File upload without `mimes` / `max` rules, or a user-controlled path or file name reaching `Storage` or the
  filesystem.
- `shell_exec` / `exec` / `Process` with input not escaped; `unserialize` on untrusted data.
- Secrets or personal data written to logs, exceptions or responses.
- A route excluded from CSRF, or a webhook with no signature check.
- Rate limiting missing on login, password reset, OTP / passkey and other public POST endpoints.
- A token, code or session lifetime longer than its use needs, with no reason given; a limit or switch whose `0`, empty
  or `null` value turns the check off. (local)
- `env('X', ...)` with a fallback that is unsafe in production (a secret, debug on, any origin allowed), or
  `APP_DEBUG=true` in a production config or deploy guide. (local)

Eloquent and data:
- N+1: a relation read inside a loop, a resource or an Inertia prop without `with()` / `load()`.
- A new `where`, `join` or `orderBy` on a column with no index, on a table that grows (check the migrations); a new list
  with no pagination or limit.
- An `UPDATE` or `DELETE` with no `WHERE`, or a query builder `update()` / `delete()` with no condition, unless the whole
  table is meant.
- A migration that rewrites a busy table (changing a column's type, length or charset) without saying so; a
  migration with no working `down()` where the project expects one. (local: when production and local run different
  database versions, syntax or functions that only the newer version accepts.)
- Money, quantities or dates without a cast (`decimal`, `immutable_datetime`); floats for money.
- A queued job that is not safe to run twice (no unique key, no check that the work is already done).
- Check-then-write (`exists()` / `first()`, then `create()`) with no unique index behind it, or with the index but the
  violation reaching the user as an error page. `firstOrCreate` / `updateOrCreate` handle the violation themselves:
  flag them only when the index is missing.
- Code and schema that do not match during the deploy, in either direction: new code that needs a column before
  `migrate` has run, or a dropped / renamed column that running code or a queue worker still reads.
- `dd()`, `dump()` left in.

## Lens: WordPress (diff touches `*.php` in a plugin, theme or site; the Laravel-only items above do not apply)

All items are (local).

- Permissions: an admin page, `admin_post_*` / `wp_ajax_*` handler or REST route that changes or shows data with no
  `current_user_can()`; a REST route whose `permission_callback` is missing or `__return_true` for anything not public;
  a `wp_ajax_nopriv_*` handler that does more than a visitor may. `is_admin()` only tells the screen, not the right.
- Nonces: a form or AJAX action that changes state with no `check_admin_referer()` / `check_ajax_referer()` /
  `wp_verify_nonce()`, or whose result is not checked. A nonce does not replace the capability check.
- Escaping: output with no `esc_html()`, `esc_attr()`, `esc_url()` or `wp_kses()` at the place it is printed, stored
  options and post meta included.
- Input: `$_GET` / `$_POST` / `$_REQUEST` used with no `wp_unslash()` and `sanitize_*()`.
- SQL: a variable inside a `$wpdb` query string instead of `$wpdb->prepare()`; a `LIKE` value with no
  `$wpdb->esc_like()`; a table or column name taken from the request with no allow list.
- Files: an upload that skips `wp_handle_upload()` and its type check; a plugin or theme file that runs when opened
  directly (no `ABSPATH` check) and does something.
- Queries: `posts_per_page => -1` on content that grows; `get_post_meta()` or a new `WP_Query` inside a loop with the
  meta cache off; large options that autoload on every page.

## Lens: Vue 3 / Inertia (diff touches `*.vue`, or `*.ts` / `*.js` under `resources/js`)

Security:
- `v-html` with data that a user can influence, with no sanitizer at the same place.
- `:href` / `:src` bound to a user-controlled URL with no scheme check (`javascript:`, `data:`).
- Tokens or secrets in `localStorage` / `sessionStorage`, or in a `VITE_*` variable (these end up in the bundle).
- (local) Inertia props or shared data (`HandleInertiaRequests::share`) that pass a whole model or collection, exposing
  fields the page does not need (hidden attributes, other users' data).

Reactivity:
- `reactive()` state replaced as a whole (`state = {...}`) instead of mutated; `reactive()` on a primitive.
- A watcher getter that returns the ref object (`watch(() => someRef, ...)`) instead of its value
  (`watch(() => someRef.value, ...)`); `watch(prop)` on a destructured prop (Vue 3.5 needs a getter: `watch(() => prop, ...)`).
- A ref read once into a plain variable (snapshot) where the code expects it to update.
- `v-model` on a computed with no setter (input ignored).
- (local) An Inertia form (`useForm`) whose state is not reset or refreshed after a successful submit, so the page
  shows stale data after the save.

Composables and components:
- A watcher, interval, listener or fetch started in a composable or component with no cleanup (`onUnmounted`,
  `onCleanup`, `AbortController`).
- Side effects at module scope in a composable (shared across every component that uses it).
- A prop mutated directly; a prop with no type.
- `v-for` with no `:key` or with the index as key on a list that reorders; `v-if` and `v-for` on the same element.
- `v-bind="$attrs"` without `inheritAttrs: false`.
- Accessibility: a clickable `div` / `span` instead of a button or link; an input with no label; an icon-only button or
  link with no accessible name (`aria-label`, `title` or `sr-only` text all count).
- A Pinia action or async handler with no error path, leaving state half-updated.
