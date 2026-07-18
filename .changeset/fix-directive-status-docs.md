---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Fixed the `eslint-sh` and `@eslint-sh/eslint-plugin` READMEs' Status sections, which falsely
claimed disable directives / inline config were out of scope for this milestone — that surface
(`getDisableDirectives()`, `getInlineConfigNodes()`, `applyInlineConfig()`, all four
`# eslint-disable*` forms, `noInlineConfig` interplay) has been implemented and live since the
directive-suppression-surface change. Also documented the previously-undocumented
`languageOptions.directivePrefix` option and aligned the `validateLanguageOptions` doc comment
with `validateShellLanguageOptions`'s option list.
