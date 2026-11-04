---
'@eslint-sh/ast-services': minor
---

Add the `@eslint-sh/ast-services` package with `format(text, options?)`, which returns canonical shfmt-style text by parsing and printing through `sh-ast`. Options are the printer's options plus the parse `Variant` and `Filename`, typed from `sh-ast`. Formatting is idempotent, and a syntax error throws `FormatSyntaxError` (carrying UTF-16 `offset`, `line` and `column`) rather than returning partial output. The package ships ESM and CommonJS builds.
