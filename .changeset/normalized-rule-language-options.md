---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Type `ShellRuleContext["languageOptions"]` (and `ShellRule`'s language options) as `NormalizedShellLanguageOptions`, which is what rules receive at run time. `context.languageOptions.dialect` is now `ShellDialect` instead of `ShellDialect | undefined`, so rules no longer need `?? 'bash'`. `ShellLanguageOptions` stays the type of the config-facing input. Type-only change; code that assigns a `ShellRuleContext` to a type expecting the raw shape keeps compiling.
