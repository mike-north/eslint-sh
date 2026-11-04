---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Document linting code you don't control. A new guide, `docs/untrusted-code.md`, shows what a script's `# eslint-disable` and `# eslint <rule>: off` comments can switch off, a policy config with `linterOptions.noInlineConfig` that ignores them (and what `reportUnusedDisableDirectives` does and doesn't add), a command that runs ESLint from outside the checkout under review so that files in it can't change the configuration or the exit code, a check for files the policy's patterns miss, and what a clean lint still doesn't tell you. Both READMEs link to it.
