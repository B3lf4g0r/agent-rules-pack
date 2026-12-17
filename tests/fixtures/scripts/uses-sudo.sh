#!/usr/bin/env bash
# fixture: a script that becomes root
if sudo -n true 2>/dev/null; then
    sudo apt-get update
fi
