---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/require-tty-guard` rule, enabled at `error` in the `agent-authored` preset. It reports `read` and `select` that are not guarded by a `[ -t 0 ]`, `test -t 0` or `[[ -t 0 ]]` test, because an unguarded prompt hangs when a script runs without a terminal. A command is guarded when it is inside an `if` whose condition contains the test or to the right of the test in an `&&` chain; it is also clean when its stdin is redirected or piped, or for `read -u N` from a non-zero descriptor. The check is syntactic: a guard in a calling function is not seen. The `commands` option replaces the checked commands, and each report carries a suggestion that wraps the statement in `if [ -t 0 ]; then … fi`.
