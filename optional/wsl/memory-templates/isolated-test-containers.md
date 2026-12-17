---
name: isolated-test-containers
description: "WSL setups: tests needing their own services run in an nspawn container with its own network (veth + NAT); never stop/restart/reconfigure a WSL service; a second WSL distro does not isolate"
metadata:
  type: feedback
---

Tests that need their own services (MariaDB, nginx, PHP-FPM, Redis, sshd) run in a `systemd-nspawn` container under `/var/lib/machines/<project>-test` with **its own network namespace** (`--network-veth` + NAT via systemd-networkd's `ve-*` handling), so its ports never collide with the WSL distro's own. **Never stop, restart or reconfigure a WSL service** (MariaDB, nginx, Redis, …) to make a test fit: several projects run in the same WSL at the same time and depend on them. A second WSL distro is no fix: all WSL2 distros share one network (one IP, one `localhost`). The setup (host side and per-project `.nspawn` file) is in the WSL section of `~/.claude/CLAUDE.md`. Creating a new project's container is a WSL change: ask once. Before any long run, check whether CI already runs the suite, and run it there once instead.

**Why:** stopping a shared database for a long test run leaves every other project on the machine without it, for as long as the run lasts. The PreToolUse hook `ask-risky.sh` asks before any service stop/start, container or root-in-WSL command.

**How to apply:** before any local run that needs a service: does CI run this? does it need its own network? If the veth network is not set up yet, say so and ask once; never fall back to stopping a WSL service.
