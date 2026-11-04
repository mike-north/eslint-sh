---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

A declaration convention can now say where each declaration lives, and is told which file is being linted.

- `DeclaredCommand` is now one of three kinds, told apart by `kind`: `ScriptDeclaredCommand` (written in the script, with a `range`; `kind: 'script'` or no `kind` at all), `FileDeclaredCommand` (`kind: 'file'`, with a `path` and an optional 1-based `line`), and `ConfigurationDeclaredCommand` (`kind: 'configuration'`, with a `description`). All three, and `LintedFile`, are exported.
- `declaredCommands(sourceCode, file)` receives a `LintedFile` (`filename`, `physicalFilename`, `cwd`) as its second argument, so a convention can read a per-script sidecar next to the linted file. Resolve the sidecar from `physicalFilename`.
- `sh/no-unused-declarations` reports a declaration in the script exactly as before: same location, message and fix. A declaration in another file or in configuration reports with a new message, `unusedFileDeclaration` or `unusedConfigurationDeclaration`, that names its source (`scripts/deploy.commands:3`, or the description). It sits at line 1, column 1 with no end, and has no fix. `removeDeclaration` is only ever called with an in-script declaration.
- `sh/no-undeclared-commands` counts every kind as a declaration.
- A declaration of an unknown kind, or without its kind's fields, now stops linting with an error starting `Invalid settings.sh.declarationConvention:` that shows the declaration.
- `docs/declaration-conventions.md` has two tested sidecar examples, and says plainly that ESLint's `--cache` does not see a sidecar read while linting. The snapshot example reads sidecars when the config loads and keeps their text as data, so editing a sidecar invalidates the cache.

Migrating: existing conventions keep working unchanged at runtime, because `{ name, range }` is an in-script declaration and an unused second argument is ignored. The type changes are:

- TypeScript code that annotates a value as `DeclaredCommand` and reads its `range` should annotate it as `ScriptDeclaredCommand` instead.
- Code that reads `declaredCommands()` results should check `kind` before reading `range`: only in-script declarations have one.
- Callers pass the linted file: in a rule, `convention.declaredCommands(context.sourceCode, context)`.
