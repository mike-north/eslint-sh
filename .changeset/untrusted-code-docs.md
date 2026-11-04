---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Document linting code you don't control. A new guide, `docs/untrusted-code.md`, shows what a script's `# eslint-disable` and `# eslint <rule>: off` comments can switch off, a policy config with `linterOptions.noInlineConfig` that ignores them (and what `reportUnusedDisableDirectives` does and doesn't add), and a command that loads the config, ESLint and the plugin from outside the checkout under review. Both READMEs link to it.
