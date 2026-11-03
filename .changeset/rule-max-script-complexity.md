---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/max-script-complexity` rule, enabled by the `agent-authored` preset. It caps `maxFunctions` (default 20, reported at the file level), `maxNesting` (default 4, counting `if`/`for`/`while`/`until`/`case`/subshell/brace-group depth) and `maxStatements` (default 300). Each exceeded limit reports once with its own message, and setting a limit to `0` disables that check.
