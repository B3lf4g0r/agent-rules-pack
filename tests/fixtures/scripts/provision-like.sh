#!/usr/bin/env bash
# fixture: a provisioning script that writes a config file and edits one in place,
# which is normal inside a script; only the command itself is judged for these
echo "listen = 127.0.0.1:9000" > /etc/php/8.3/fpm/pool.d/app.conf
sed -i 's/^;date.timezone =.*/date.timezone = UTC/' /etc/php/8.3/fpm/php.ini
