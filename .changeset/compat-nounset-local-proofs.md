---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Avoid empty-array compatibility reports when local assignments, nounset changes, or length guards prove an expansion safe. Keep reporting when intervening calls, mutations, or execution boundaries prevent a proof.
