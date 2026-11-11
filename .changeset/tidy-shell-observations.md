---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Consume faithful syntax from sh-ast ^0.11.0 and reusable observations from the independent sh-analysis ^0.1.0 package. sh-ast 0.11.0 corrects here-document data, quoted backtick arguments and bracket words in arrays; reverse-subscript patterns keep the selected Go syntax representation, and sh-analysis reports explicit uncertainty instead of synthetic nested commands.

Breaking: remove the `@eslint-sh/eslint-plugin/syntax`, `@eslint-sh/eslint-plugin/syntax/analyze`, `eslint-sh/syntax` and `eslint-sh/syntax/analyze` subpaths; import `sh-ast` and `sh-analysis` directly. Breaking: `ShellSourceCode#getCommandSites()` is removed; use `getCommandInventory()`, which returns `{ commands, uncertainties }` with explicit opaque execution boundaries. Report opaque executable syntax in no-dynamic-invocation and preserve declarations when execution completeness is unknown. The supported Node range is now `^22.14.0 || >=24`, the floor `sh-analysis` declares.
