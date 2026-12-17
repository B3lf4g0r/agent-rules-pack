# Testing through WSL (Windows only, optional)

Add this section to `~/.claude/CLAUDE.md` when tests run in a WSL distro on Windows. It extends the core "Testing" section; the core rules still hold.

## Where tests run

- Run tests in WSL when WSL holds the database server and the PHP (or other runtime) versions the projects pin, and Windows does not. Native Windows PHP differs in ways that make tests lie: `escapeshellarg` quotes with `"`, `chmod` does nothing, there is no `pcntl`.
- A command handed to the user for `!` runs in Git Bash, so it uses Windows programs. Hand the whole suite over through the WSL wrapper, never as the bare `php artisan test …` form: `! bash ~/.claude/ops/wsl-run.sh <project path> php artisan test --parallel --processes=8`.

## WSL from Git Bash: through one wrapper

Run php, composer, node/npm/npx, shellcheck and scripts in WSL with one wrapper call: `bash ~/.claude/ops/wsl-run.sh [--out <file>] <project> <program> [args]`, Git Bash paths (`/c/...`) only, script and `--out` file inside the project (e.g. `… --out <project>/temp/YYYY-MM-DD-<topic>/out.txt <project> sh <project>/temp/YYYY-MM-DD-<topic>/run.sh`, then Read the out file).

- Raw `wsl … /mnt/c/…` and `wsl … bash -lc '…'` prompt every time: the permission check does not map `/mnt/c` and cannot trace `bash -c`. Add a `memory-guard.rules` line that denies the forms the wrapper covers.
- Raw `wsl` stays for root, apt / systemctl / machinectl, mysql and Linux-only paths; those prompt.
- A project script that itself calls `wsl` runs from Git Bash as before, not through the wrapper.
- Anything with `$`, loops or `$(…)` goes in a script file (written with Write) run through `sh`.

## Mirror projects: code on Windows, WSL runs in an ext4 copy

Tests over `/mnt/c` are slow (about ten times slower than on the distro's own ext4 disk). For a project listed in `~/.claude/ops/mirror-projects.txt`, the wrapper syncs the project one way into a copy under the WSL user's home and runs there; arguments under the project point into the copy.

- The sync leaves out `.git`, `vendor`, `node_modules`, `storage/logs`, `storage/framework`, `public/build`, `backups` and every `.env.*` except `.env.example` / `.env.testing`.
- Two runs on the same project wait for each other.
- Edit code only on Windows: the copy is overwritten at every run.
- After the run the wrapper brings back `storage/logs/`, files created or changed under `temp/` (not deletions, never over a newer Windows file) and any changed `composer.json` / `composer.lock` / `package.json` / `package-lock.json`. For any other file the run changed it prints "changed in the mirror, OVERWRITTEN at the next run": when that appears (a formatter, `artisan make:*`, a script writing files), redo the change on the Windows side.
- A script that writes files git tracks (an import report, captured fixtures under `docs/`) runs with `wsl-run.sh --direct …`, on `/mnt/c`.
- `vendor/` and `node_modules/` for tests exist only in the copy (first run: `… <project> composer install`, `… npm ci`); Windows keeps its own for the editor.

## Isolated test services: a container with its own network

Several projects run in the same WSL distro at the same time, and every WSL2 distro shares one network (one IP, one `localhost`), so a second distro does not isolate anything. A test that needs its own services (MariaDB, nginx, PHP-FPM, Redis, sshd) runs in a `systemd-nspawn` container under `/var/lib/machines/<project>-test` with **its own network namespace** (`--network-veth` + NAT through systemd-networkd's `ve-*` setup), so its ports never collide with WSL's. **Never stop, restart or reconfigure a WSL service** to make a test fit: other projects depend on it.

Host side, once per distro (a WSL change: ask the user first):

- `systemd-networkd` runs in the distro and manages only the `ve-*` links: a drop-in under `/etc/systemd/networkd.conf.d/` keeps it off WSL's `eth0` routes, and `systemd-networkd-wait-online` is disabled.

Per project:

- `/etc/systemd/nspawn/<project>-test.nspawn` with `VirtualEthernet=yes`, `PrivateUsers=no`, `ResolvConf=off`, the checkout bound read-only.
- `systemd-networkd` enabled inside the rootfs, and public resolvers in its `/etc/resolv.conf` (WSL's resolver lives on WSL's own `lo`).
- Start it with `machinectl start <project>-test` and run commands with `systemd-run -M <project>-test --wait --pipe`.

WSL stops idle distros, which halts the container: start it at the top of every run. Raising `instanceIdleTimeout` in `%UserProfile%\.wslconfig` (for example to 30 minutes, `1800000`) keeps the distro and the container's caches alive between runs; keep a cache a tool needs on the container's disk, not in its tmpfs `/tmp`.

## WSL's own git

WSL's own git needs the same git hooks: point its global `core.hooksPath` at the same hooks folder, and add `CLAUDECODE` to `env.WSLENV` in `~/.claude/settings.json` so the variable reaches `wsl`.

## Leftover processes

After a long run, check WSL too: `ps -eo pid,ppid,etime,stat,cmd --forest` inside the distro, `Get-CimInstance Win32_Process` for `wsl.exe` / `bash.exe` on Windows. Stop only the processes of that run. An open handle from WSL locks files under `/mnt/c`, and a leftover process keeps the distro from stopping when idle.
