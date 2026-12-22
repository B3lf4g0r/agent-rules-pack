#!/usr/bin/env node
'use strict';
// Checks for core/ops/redact.js: a git remote never shows its account name, a MySQL command never its -p password.
const assert = require('assert');
const path = require('path');
const { redact } = require(path.join(__dirname, '..', 'core', 'ops', 'redact.js'));

const cases = [
  ['git' + '@github.com:someacct/repo.git', 'someacct'],
  ['https://github.com/someacct/repo', 'someacct'],
  ['https://someuser@example.org/x.git', 'someuser'],
  ['mysql -phunterdoi shop', 'hunterdoi'],
  ['mysqldump -h db -uroot -p"hunter doi" shop', 'hunter doi'],
];
for (const [input, secret] of cases) {
  const out = redact(input);
  assert.ok(!out.includes(secret), `"${secret}" still visible in: ${out}`);
  console.log(`OK  ${input} -> ${out}`);
}
for (const same of ['mkdir -p storage/logs', 'mysql -uroot -p shop']) assert.strictEqual(redact(same), same);
console.log(`Result: ${cases.length + 2} OK`);
