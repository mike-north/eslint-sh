---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

A declaration convention can now say where each declaration lives, and is told which file is being linted.

- `DeclaredCommand` is now one of three kinds, told apart by a required `kind`:
  - `ScriptDeclaredCommand` (`kind: 'script'`, with a `range` inside the text): written in the script.
  - `FileDeclaredCommand` (`kind: 'file'`, with a `path` and an optional 1-based `line`): written in another file. `path` says where to look, relative to `cwd` unless absolute.
  - `DescribedDeclaredCommand` (`kind: 'described'`, with a `description`): from a source that can only be described in words, such as a list in the config or a tool registry snapshot. `description` holds those words.

  All three, and `LintedFile`, are exported.

- `declaredCommands(sourceCode, file)` receives a `LintedFile` (`filename`, `physicalFilename`, `cwd`) as its second argument, so a convention can read a per-script sidecar next to the linted file.
- New `readDeclaredCommands(convention, context)` (with `DeclarationReadContext`): the checked path the built-in rules use, for a pack rule to read declarations the same way.
- `sh/no-unused-declarations` reports a declaration in the script exactly as before. A declaration in another file or a described source reports `unusedFileDeclaration` or `unusedDescribedDeclaration`, naming its source once (`scripts/deploy.commands:3`, or the description). It sits at line 1, column 1 with no end, and has no fix. In a script with a shebang no comment can silence that report; the docs give the ways out (a `files` override, bulk suppressions, or fixing the declaration).
- `sh/no-undeclared-commands` counts every kind as a declaration.
- A declaration with a missing or unknown `kind`, without its kind's fields, or with a `range` outside the text now stops linting with an error starting `Invalid settings.sh.declarationConvention:`.
- `docs/declaration-conventions.md` has two tested sidecar examples and says what `eslint --cache` does and does not see.

Migrating:

- Add `kind: 'script'` to every in-script declaration your convention returns: `{ name, range }` becomes `{ kind: 'script', name, range }`.
- In a rule of your own, read declarations with `readDeclaredCommands(convention, context)`, and check `kind === 'script'` before reading `range`.
