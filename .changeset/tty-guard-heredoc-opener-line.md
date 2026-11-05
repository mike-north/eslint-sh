---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

`sh/require-tty-guard` no longer suggests a wrapper that pulls a following command into the guard. For `read x 3<<EOF; echo hi` the suggestion wrapped the whole line, so `echo hi` ran only when stdin was a terminal. A statement whose here-document opener shares its line with another command or a comment is now reported without a suggestion.
