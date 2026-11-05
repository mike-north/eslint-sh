---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Document linting code you don't control. A new guide, `docs/untrusted-code.md`, shows what a script's `# eslint-disable` and `# eslint <rule>: off` comments can switch off, a policy config with `linterOptions.noInlineConfig` that ignores them (and what `reportUnusedDisableDirectives` does and doesn't add), a recipe that runs ESLint from a job directory outside the contributor's files, with guards that refuse anything else in that directory and a `node_modules` in any parent, so that the contributor's files can't change the configuration or the exit code, a check for files the policy's patterns miss, and what a clean lint still doesn't tell you. Both READMEs link to it.
