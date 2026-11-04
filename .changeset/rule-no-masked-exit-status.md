---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/no-masked-exit-status` rule, enabled in `configs['agent-authored']` (not in `recommended`, which runs beside shellcheck). It reports a `local`, `declare`, `typeset`, `export` or `readonly` operand whose value contains a command substitution (`local x=$(cmd)`), because the builtin's exit status replaces the command's and neither `set -e` nor `&&` sees a failure (shellcheck SC2155). It reads the builtins behind `builtin` and `command`, and skips process substitutions and array values. Options: `builtins` (default all five), `onlyWithErrexit` (default `false`) and `allowShebangOnly` (default `false`). There is no autofix; an editor suggestion declares the variable first and assigns it on its own statement (`export` assigns first, then exports), withheld where the split would change meaning.
