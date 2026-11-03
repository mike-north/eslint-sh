---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `DeclarationConvention` extension point, which defines how a project declares the external commands its scripts use. A convention implements `declaredCommands(sourceCode)`, which returns each declared command's `name` and source `range`. It can also implement an optional `removeDeclaration(sourceCode, declared, fixer)` hook that returns the fix deleting one stale declaration. Bind a convention with `settings: { sh: { declarationConvention } }`. A value without a `declaredCommands` method stops linting with an error that names the setting. The reference convention, `commentPragma`, reads `# uses: jq curl` comments from a script's header. A word starting with `#` ends a pragma's name list, so `# uses: jq # for json` declares only `jq`. Its edit hook removes a single name, or the whole line, including its line ending, when that name was the line's last. `docs/declaration-conventions.md` documents the interface and includes a tested example of a custom convention.
