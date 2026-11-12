---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Traverse shell syntax trees without recursion. Building the lint view, ESLint's traversal steps, `walkShell`, the printed-fix copy returned by `getEditableSyntax`, and the rule helpers that search a subtree now use an explicit stack, so a very long left-nested command list or arithmetic expression no longer fails with a `RangeError`.
