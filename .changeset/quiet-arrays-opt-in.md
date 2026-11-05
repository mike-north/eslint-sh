---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Make `sh/compat/no-nounset-empty-array` an explicit opt-in for the `bash-3.2` preset, reducing findings where caller or helper contracts guarantee non-empty arrays. Enable it explicitly for scripts using `set -u` on Bash below 4.4 with arrays that can really be empty. The rule and its Bash 4.4 boundary are unchanged; `posix-portable` retains its existing membership.
