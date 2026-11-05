---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Rename `languageOptions.shellVersion` to `languageOptions.minBashVersion` and
`ShellSourceCode.shellVersion` to `ShellSourceCode.minBashVersion`. Migrate configs
and custom rule reads to the new name; the old option is removed and now fails
with migration guidance. The normalized and JSON option types use the new name.

`minBashVersion: '3.2'` requires support for Bash 3.2 and every newer Bash, with no
upper version limit. It is accepted only with `dialect: 'bash'` (the default) or
`'bats'`; remove it for `posix`, `mksh` and `zsh`. The `bash-3.2` preset uses the
new option, and compatibility diagnostics describe required support while
preserving their portable alternatives.
