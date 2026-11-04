---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Add "Test your rule" to the custom-rule tutorial. It shows how to test a custom rule with ESLint's `RuleTester`, with `plugins: { sh }` and `language: 'sh/sh'` set, and covers a valid case, an invalid case with `messageId`, a fixer's `output`, and a suggestion. The runnable example ships as `docs/examples/no-backticks-rule-tester.mjs`. The tutorial's opening no longer points at repository test files.
