---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add rule-author helpers to `ShellSourceCode`. `resolveWordText(word)` returns a word's literal text, or `null` when its value depends on run time. `getCommandName(callExpr)` returns the static command word without following wrappers. `resolveInvokedCommand(callExpr, { transparentWrappers? })` returns the command actually run once wrappers such as `env`, `sudo`, and `exec` are followed, or `null` when a dynamic word is in the way (for example, `sudo -u x "$prog"`). The `dialect` and `shellVersion` accessors return the file's normalized language options. Every helper delegates to `sh-ast/analyze`, so all rules get the same answer.
