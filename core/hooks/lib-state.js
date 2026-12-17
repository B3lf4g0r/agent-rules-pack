// Shared hook input reader (lang-gate.js, stop-check.js, post-edit.js, post-compact.js).
'use strict';
const fs = require('fs');

function readInput() {
    try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch (e) { return {}; }
}

module.exports = { readInput };
