#!/usr/bin/env bash
# fixture: the same wrapper, written with braces
set -eu
exec php artisan test "${@}"
