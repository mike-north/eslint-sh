---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `sourceCode.getCommandSites()` for rules that need every command in a file. It returns one `ShellCommandSite` per command invocation, in source order, from `sh-ast/analyze`'s `enumerateCommands`, including commands inside functions, pipelines, `$(…)`, `<(…)`, `case` arms, and loops. Each entry carries the `CallExpr` node a rule can report on (the same object a `CallExpr` listener receives), its `context` frames (outermost first), its resolved `argv0` and `argv`, and `resolveInvokedCommand(options?)` for following wrappers such as `sudo` and `env`. Assignment-only statements such as `FOO=1` have no entry. Enumeration runs at most once per file and is shared with `getCommandName` and `resolveInvokedCommand`.

`ShellCommandSite`, `CommandContext`, `WordResolution`, and `ResolveArgv0Options` are now exported as types from the package root, so rules don't need to import `sh-ast/analyze`. The custom-rule tutorial has a new "Every command in the file" section with a runnable example.
