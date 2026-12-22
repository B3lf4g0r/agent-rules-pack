# Whole-project checks

What only shows when the whole project is in view. The per-file checks (security, N+1, silent failures, tests) are in the
`review-lenses` skill and are not repeated here. The same bar holds: a finding needs file:line and the path that makes
it true.

## Code

- Structure: where requests enter, where the rules live, where data is read and written. Name the places that break the
  project's own layout, not a layout you prefer.
- Duplication: the same rule or query written in several places, above all copies that already differ. Cite two of them.
- Dead code: a class, route, view or function nothing uses. Quote the search that found no use, and allow for names built
  at run time (routes, events, container bindings, hooks, templates).
- Errors: one way of handling them, or a different one per file; what the user sees and what the log keeps.
- Tests: which of the risky paths (sign-in, permissions, money, deletion, imports) have one. Count what exists; do not
  run it.

## Configuration

- Debug mode, error display, default accounts or open CORS in a file production uses.
- Files a web server would hand out: backups, dumps, logs, `.git`, `.env`, installers under the public folder.
- Session and cookie flags, HTTPS redirects, trusted proxies, upload folders where a script can run.
- Versions of the language, framework and platform that no longer get security fixes (check the date online, cite it).

## Performance

Without a measurement every item is written with "probably".

- Indexes: columns in `WHERE`, `JOIN` and `ORDER BY` of queries on tables that grow, against the migrations or the schema.
- Lists with no limit or pagination; a whole table loaded to count or filter in code.
- Cache: a costly result computed on every request; a cached one never cleared after a change, or shared between users.
- Queues: mail, HTTP calls, exports or image work done inside the request.
- Assets: unminified or unused bundles, large images, scripts loaded on every page for one of them.
