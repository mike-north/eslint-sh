---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

The plugin object's `rules` is now typed `Record<string, RuleDefinition>` (from `@eslint/core`) instead of `{}`, in preparation for built-in rules. It is still empty at runtime. Every built-in rule will declare `meta.languages: ["sh/sh"]`, so ESLint reports a configuration error if one is enabled for a non-shell file, and its `meta.docs.url` will link to its page under `docs/rules/`.
