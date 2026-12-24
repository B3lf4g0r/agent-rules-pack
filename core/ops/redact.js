// Shared redaction for anything printed from Claude Code transcripts.
// Used by extract-history.js and recall.js. Heuristic: a secret with no digit
// or no capital letter, typed with no keyword next to it, can still pass.
'use strict';

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[abpr]-[A-Za-z0-9-]{10,}/g,
  /base64:[A-Za-z0-9+/=]{20,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /((?:password|passwd|pwd|secret|token|api[_-]?key|DB_PASSWORD|MAIL_PASSWORD)\s*[:=]\s*)\S+/gi,
  // the password glued to -p of a MySQL client (mysql -uroot -pX)
  /(\b(?:mysql|mariadb)[\w-]*(?:\.exe)?\s(?:[^\n;|&]*?\s)?-p)("[^"]*"|'[^']*'|[^\s"';|&]+)/g,
  // any .env-style KEY=value (DB_USERNAME=, MAIL_HOST=, APP_KEY=, ...)
  /(\b[A-Z][A-Z0-9_]{2,}\s*=\s*)("[^"]*"|'[^']*'|\S+)/g,
  // value after a password / user word in English or Romanian ("parola: x", "user x", "pass x")
  // whole words only, so "Users/" in a path or "passenger" do not match
  /((?<![\w/])(?:parol[aăe]|password|passwd|pass|pwd|user(?:name)?|utilizator|login)(?![\w/])\s*(?:este|e|is|:|=|-)?\s*)(\S+)/gi,
  // user part of git remote URLs (https://user@host, the SSH form git-at-github.com:user/, github.com/user/);
  // before the e-mail pattern, which would otherwise eat "git" + "@github.com" and leave the account visible
  /(https?:\/\/)[^@\s/]+@/g,
  /((?:git@)?github\.com[:/])[A-Za-z0-9_.-]+(?=\/)/g,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
  // phone numbers (Romanian mobile/landline, international)
  /(?:\+|00)?(?:40)?\s?0?[237]\d{2}[\s.-]?\d{3}[\s.-]?\d{3,4}\b/g,
  // password-shaped words: upper + lower + digit mixed, no separators
  /\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[a-z])(?=[A-Za-z0-9]*[A-Z])[A-Za-z0-9]{6,24}\b/g,
  // one-time device / login codes like ABCD-1234
  /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g,
  /\b[A-Za-z0-9+/_-]{40,}\b/g,
];

function redact(s) {
  let out = s;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (m, p1) => (typeof p1 === 'string' && m.startsWith(p1) ? p1 + '[hidden]' : '[hidden]'));
  }
  return out;
}

module.exports = { redact, SECRET_PATTERNS };
