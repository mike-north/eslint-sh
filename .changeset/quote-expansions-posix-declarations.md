---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`sh/quote-expansions` no longer reports the value of a `NAME=value` operand of `local`, `export`, `readonly`, `declare` or `typeset` under `dialect: "posix"` (for example `local x=$1` in a `#!/bin/sh` script). Under `posix` the parser reads these utilities as ordinary commands, so the assignment value was reported as a split argument, although the rule exempts assignment values in every dialect but zsh. A bare operand (`local $names`) still reports.
