#!/usr/bin/env bash
# fixture: runs the whole suite with no file or filter
php artisan test > /tmp/full-suite.txt 2>&1
