---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

`sh/no-undeclared-commands` and `sh/no-unused-declarations` now get the commands a file uses from `@eslint-sh/ast-services`' `harvestFileCommands`, the same harvest that package exposes to CI tools, run over the parse ESLint lints. The plugin now depends on `@eslint-sh/ast-services`. Findings are unchanged.
