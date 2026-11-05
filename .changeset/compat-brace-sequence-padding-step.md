---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `sh/compat/no-brace-sequence-padding-step`, which reports zero-padded (`{01..10}`) and stepped (`{1..10..2}`, `{a..e..2}`) brace sequences when the target shell lacks them (Bash 4.0; POSIX sh has no brace expansion). Bash 3.2 expands the padded form without the padding and leaves the stepped form as a literal word, with no error. The rule is in the `bash-3.2` and `posix-portable` presets.
