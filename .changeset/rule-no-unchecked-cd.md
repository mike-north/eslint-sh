---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `sh/no-unchecked-cd`, which reports `cd`, `pushd` and `popd` whose failure is not checked, with a suggestion that appends ` || exit`. It is quiet in files that enable `set -e` in their prologue (option `ignoreWhenErrexit`, default `true`), and is enabled at `error` in the `recommended` and `agent-authored` presets.
