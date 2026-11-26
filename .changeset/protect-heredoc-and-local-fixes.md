---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Refuse printed fixes when carriage returns may change a heredoc boundary. Keep `prefer-local` fixes executable with CRLF and withhold them for names that may read an inherited value before assignment. Account for Zsh `disable -f` and variable-only `unset` when pruning dependency declarations. Recognize `env -S` shebangs with signal options or expansions in interpreter arguments.
