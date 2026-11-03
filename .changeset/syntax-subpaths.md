---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `@eslint-sh/eslint-plugin/syntax` and `@eslint-sh/eslint-plugin/syntax/analyze`. They re-export
the complete public surface of `sh-ast` (currently `sh-ast@^0.6.1`) and `sh-ast/analyze` from the
plugin's own `sh-ast` dependency, the same module instance the language parses with. Custom rules
that edit or analyze faithful syntax (`walk`, `printSync`, `PrintOptions`, `Node`, `Word`,
`enumerateCommands`, `DEFAULT_TRANSPARENT_WRAPPERS`, …) no longer need their own `sh-ast` install
at a matching version. The package root is unchanged and keeps its view-aware exports such as
`resolveWord(ShellNode)`.

These subpaths track the plugin's pinned `sh-ast` minor: an `sh-ast` 0.x minor bump is a minor
bump of the plugin.

`eslint-sh` now re-exports the plugin root's named exports and provides `eslint-sh/syntax` and
`eslint-sh/syntax/analyze`, so a project that installs only `eslint-sh` can import
`resolveWord` and the syntax subpaths under pnpm's strict layout.
