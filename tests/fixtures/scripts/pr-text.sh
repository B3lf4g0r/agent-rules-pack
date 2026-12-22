#!/usr/bin/env bash
# Guard fixture, never run: a PR text that names the agent rules file.
gh pr create --title "Fix login" --body "See CLAUDE.md"
