---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Protect printed subtree replacements when a heredoc extends beyond the source range, and preserve literal vertical tabs and form feeds in printed fixes. Keep background assignments out of `prefer-local` and retain external command declarations when a function of the same name might not be defined at the call. Insert shebangs at byte zero with LF, and require `env` split-string syntax for multiple operands.

Keep CRLF strict-mode prologues executable, recognize static quoted and clustered `env` split-string shebangs, isolate coprocess and disowned assignments, and reject printed replacements across interleaved heredoc headers.
