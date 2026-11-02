---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Adapt the faithful sh-ast 0.4 syntax API into an ESLint-owned view with lowercase fields, UTF-16 ranges and locations, comment traversal, and selector support. Export ShellNode, ShellFile, ShellComment, ShellPosition, and ShellDialect view types; resolveWord now uses the original parsed Word associated with a lint view. Empty and comment-only files remain valid lint inputs, and syntax diagnostics and fixes retain multibyte source coordinates.
