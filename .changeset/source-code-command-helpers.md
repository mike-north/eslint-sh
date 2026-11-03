---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add rule-author helpers to `ShellSourceCode`. `resolveWordText(word, options?)` returns a word's literal text, or `null` when `sh-ast/analyze` does not report it static. `getCommandName(callExpr)` returns the static command word without following wrappers. `resolveInvokedCommand(callExpr, { transparentWrappers? })` follows wrappers such as `env`, `sudo`, and `exec` and returns the full `Argv0Resolution` (now re-exported), including the wrapper `chain` and why an effective command is unknowable (for example, `sudo -u x "$prog"`). Commands are enumerated once per file, only when a rule asks. The `dialect` and `shellVersion` accessors return the file's normalized language options. Every helper delegates to `sh-ast/analyze`, so all rules get the same answer.
