---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/prefer-local` rule, enabled in `configs['agent-authored']`. It reports a variable assigned inside a function (`x=…`, `read x`, `for x in`) that the function did not declare `local`, `declare` or `typeset`. Names assigned at top level before the function, `export`ed or `declare -g` names, and UPPER_CASE names are exempt. Options: `allow` (a list of names) and `allowPattern` (default `^[A-Z][A-Z0-9_]*$`). The autofix inserts `local x` as the first statement of the function body without rewriting the assignment, so `x=$(cmd)` keeps the exit status of `cmd`. The rule is inert under `dialect: "posix"`.
