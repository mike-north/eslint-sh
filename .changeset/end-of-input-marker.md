---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
'@eslint-sh/ast-services': minor
---

A file in which the parser silently drops text at a U+0080 now fails with a fatal parse error at that character instead of being linted only up to it. The parser reads U+0080 as end of input in some positions (a comment, an unquoted word, the start of the file, a word or line of its own at the end of the file, an unquoted heredoc delimiter): it returned a tree for the text before the character with no error, and every rule silently skipped the rest of the file (an `eval` after it went unreported). `format` likewise returned only the code before the character, and now throws `FormatSyntaxError`; `createEditor` now throws a `ParseError` instead of returning the truncated tree. A U+0080 the parser reads as an ordinary character (the body of a heredoc with a quoted delimiter, after a backslash, at the end of a word or comment) loses nothing and keeps linting, formatting and editing as before, and one the parser rejects (inside quotes, `$'...'`, `$(...)`, a case pattern, an unquoted heredoc body) keeps the parser's own error.
