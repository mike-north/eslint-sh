---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Renamed the quick-start config example in the `eslint-sh` and `@eslint-sh/eslint-plugin`
READMEs from `eslint.config.js` to `eslint.config.mjs`. The documented `import`-based example
crashed with `SyntaxError: Cannot use import statement outside a module` in the common case of a
fresh CommonJS project (`npm init -y`); `.mjs` is always parsed as ESM regardless of the
project's `"type"` field, so the copy-paste example now works without also requiring
`"type": "module"`.
