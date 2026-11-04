---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`ShellListener`, `ShellTypedListeners` and `ShellNodeField` are now exported from the package entry point. They are the types `ShellRuleVisitor` and `ShellNodeMap` are built from, so a helper that builds listeners for several rules can name its return type with a named import instead of indexing into `ShellRuleVisitor`. `ShellNodeField` is the former internal `ViewValue`. API Extractor's `ae-forgotten-export` is now an error in every package, so a public type can no longer refer to an unexported symbol.
