---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Consolidated the install steps, config example, `languageOptions` reference table, and
capability note into a single quickstart in the `eslint-sh` package's README, added a new
troubleshooting section there, and trimmed the `@eslint-sh/eslint-plugin` README down to a
one-line pointer plus its plugin-specific API reference and rule-authoring content, so the
same setup steps aren't repeated (and don't drift) across multiple READMEs. Removed leftover
"not yet published" placeholder language now that publishing is imminent.
