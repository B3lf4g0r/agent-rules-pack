---
name: test-env-parity
description: ALL projects — a feature that touches cache, sessions, file permissions, proxies / TLS, host routing or the database schema gets a test that sets the production value (a new migration runs on the production DB engine before commit), and one real check on the deployed server; green tests on test defaults prove nothing there
metadata:
  type: feedback
---

**Green tests on the test environment's defaults do not prove a feature works in production** when it touches a setting where the two differ. Before calling such a feature done:

1. **Name the production values that matter** and how the test environment differs: cache store (prod `database` / `redis` vs tests `array`: serialization, `serializable_classes`), session driver and cookie domain (one session shared by subdomains), file owners and modes (CLI user vs web server user, umask, setgid), proxies / TLS (a CDN in "flexible" mode sends http to the origin), host / domain routing, built assets (Vite manifest), queue and scheduler drivers, the database engine (tests on SQLite `:memory:` vs prod MariaDB / MySQL: 64-character identifier limit, strict column types, non-transactional DDL that leaves a half-created table behind).
   **A new or changed migration runs on the production engine before its commit**: the project's test (or a fresh migrate) against a test database on the same engine, then a check that the tables and index names are there. The project's memory names the database and the command.
2. **Write the test with the production value set** (e.g. `config(['cache.default' => 'database'])` around the feature), and watch it fail on the bug before the fix.
3. **After the deploy, one real check on the server** (the page in a browser, the log, the file on disk) before reporting done, and say plainly what was and was not checked there.

**Why:** each of these differences lets a bug pass every test and break only after deploy: http redirects behind a proxy, files the web server cannot read because the CLI created their folders, cached objects the app refuses to unserialize, a session shared across subdomains, a generated index name one character over the engine's limit that leaves a half-done migration.

**How to apply:** in the design / plan of anything touching those areas, list the prod values and add the parity test; in the final report, separate "tested" from "checked on the server". See [[think-before-acting]], [[long-runs-end-clean]].
