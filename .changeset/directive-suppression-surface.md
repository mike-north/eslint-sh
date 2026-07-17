---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`ShellSourceCode` now implements the suppression and inline-config surface: `getDisableDirectives()`
recognizes all four disable-comment forms (`# eslint-disable`, `# eslint-enable`,
`# eslint-disable-line`, `# eslint-disable-next-line`) with rule lists and `-- justification`
capture, and `getInlineConfigNodes()`/`applyInlineConfig()` support whole-file inline rule config
(`# eslint rule-a: "error"`). `languageOptions.directivePrefix` lets consumers configure a
non-default directive prefix (default `"eslint"`). `linterOptions.reportUnusedDisableDirectives`
now reports unused directives with no plugin-side special-casing, matching `@eslint/json`'s
`JSONSourceCode` precedent.
