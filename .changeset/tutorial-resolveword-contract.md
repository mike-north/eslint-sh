---
'@eslint-sh/eslint-plugin': patch
---

Correct the custom-rule tutorial and its example rule (`docs/examples/no-rm-rf-rule.mjs`): a dynamic word passed to `resolveWord` resolves to `{ static: false, reason }`, not `null`. The shipped docs no longer cite a design document that isn't included in the package.
