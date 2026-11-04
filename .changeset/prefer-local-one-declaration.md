---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`sh/prefer-local`'s autofix now declares all of a function's leaked names in one `local` statement (`local a b`), and every report in the function carries that same fix. Before, each name's fix inserted at the same offset, so ESLint applied one per pass and stopped after 10, leaving a function with more than 10 names unfixed after `eslint --fix` (11 files in the pinned corpus). Findings, messages and positions are unchanged. The output changes on unchanged input: two names used to end up as two lines (`local b` above `local a`, in reverse order of first assignment) and now are `local a b`. The declaration also covers a name whose report a directive suppressed.
