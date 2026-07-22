---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Fix the custom-rule tutorial's example rule so it actually works when copied into a real
project. The shipped example file is now named `no-rm-rf-rule.mjs` instead of `.js`, so it
still loads correctly in a default new project (which treats `.js` files as CommonJS and would
otherwise crash on the example's `import` statement). The example also now imports
`resolveWord` directly from `@eslint-sh/eslint-plugin`, which now re-exports it, so following
the tutorial no longer requires installing `sh-ast` separately.
