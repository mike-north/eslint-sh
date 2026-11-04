---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Tighten the parameter types of the `ShellSourceCode` command and word helpers so passing the wrong node type is a compile error instead of a `TypeError` while linting. `getCommandName` and `resolveInvokedCommand` now take `ShellNodeOf<'CallExpr'>`; `resolveWordText` and the `resolveWord` function now take `ShellNodeOf<'Word'>`. TypeScript callers that pass an unnarrowed `ShellNode` must check `node.type` first. The runtime checks stay for JavaScript callers.
