---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Rename `sh/compat/shebang-matches-dialect` to `sh/shebang-matches-dialect`. The rule compares the file's shebang with `languageOptions.dialect` whatever the target and never reads the version-gate table, so it does not belong in `compat/`, which now means version gates only. Its behavior, messages, and preset membership (`recommended`, `agent-authored`, `posix-portable`) are unchanged. **Breaking:** update configs and `eslint-disable` comments that name `sh/compat/shebang-matches-dialect`; ESLint reports the old id as a missing rule ("Could not find …").
