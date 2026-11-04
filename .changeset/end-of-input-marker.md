---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
'@eslint-sh/ast-services': minor
---

A file holding U+0080 now fails with a fatal parse error at that character instead of being linted only up to it. The parser reads U+0080 as end of input, so outside quotes it used to return a tree for the text before the character with no error, and every rule silently skipped the rest of the file (an `eval` after it went unreported). `format` likewise returned only the code before the character, and now throws `FormatSyntaxError`; `createEditor` now throws a `ParseError` instead of returning the truncated tree.
