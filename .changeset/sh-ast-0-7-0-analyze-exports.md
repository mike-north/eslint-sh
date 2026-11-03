---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Require sh-ast 0.7.0, which grows the `/syntax` and `/syntax/analyze` subpaths of `@eslint-sh/eslint-plugin` and `eslint-sh`:

- `…/syntax/analyze` now exports the named operator constants (`And`, `AndStmt`, `AppOut`, `DplOut`, …) and `rawOperator`, so a rule that only imports the analysis subpath can compare and construct the operator values faithful records carry.
- `resolveArgv0` results from `…/syntax/analyze`, and the root's `resolveInvokedCommand` (which returns `resolveArgv0`'s result), now include `chainIndices`: the position in the command's `argv` of each `chain` entry. When the effective command is static, its arguments are the `argv` entries after `chainIndices.at(-1)`, with no need to re-parse wrapper flags.
- `structuredClone` is now the documented way to make an independent, editable copy of a faithful syntax subtree from `…/syntax`.

Lint results and latency are unchanged. On a 700-line script, a warm `Linter.verify` takes about 33–35 ms at best and about 40–60 ms at the median with both sh-ast 0.6.1 and 0.7.0.
