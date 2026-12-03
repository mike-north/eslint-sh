---
'@eslint-sh/eslint-plugin': minor
---

Add the opt-in `sh/require-disable-justification` processor for shell scripts. It reports missing reasons on ESLint disable directives, including disable-all comments, while preserving ESLint's unused-directive reporting and fixes. Use `createDisableJustificationProcessor` to limit the check to selected rule IDs or prefixes.
