---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Reject regex options that nest one repetition inside another. `sh/no-secret-flags` and `sh/no-secret-env-reads` (`patterns`) and `sh/prefer-local` (`allowPattern`) test the configured expression against names the linted script chooses, and a pattern such as `^([A-Z]+_?)*_KEY$` could take seconds per name on a long one. Such a pattern is now a configuration error that names the rule, the option and the offending group. Rewrite it with one level of repetition, for example `^[A-Z0-9_]*_KEY$`. The default patterns and patterns without nested repetition behave as before. The rule docs explain the risk and the check's limits.
