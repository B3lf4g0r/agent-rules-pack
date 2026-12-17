#!/usr/bin/env bash
# fixture: a test wrapper that hands its arguments on
set -eu
exec php artisan test "$@"
