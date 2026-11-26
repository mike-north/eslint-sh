---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Keep `sh/prefer-local` diagnostics and leave scope changes to the script author. Recognize GNU `env -S` interpreter operands after `--argv0`, short option clusters, and assignments with expanded values. Reject ambiguous or unusable option operands and invalid signal requests. Keep unused-declaration diagnostics enabled after Bash variable-only `unset` and Zsh `disable -f` without operands.
