---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Require sh-ast 0.6. `@eslint-sh/eslint-plugin`'s `resolveWord` no longer reports a brace-expandable word such as `{rm,-rf,/x}` as static text: it now reports `{ static: false, reason: 'brace' }`, or `'unsupported'` when backslash handling around the brace makes the outcome uncertain. Quoted braces still resolve to their literal text. Parsing is also faster: on a 700-line script, warm `Linter.verify` drops from about 120 ms to about 48 ms.
