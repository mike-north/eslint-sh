---
'@eslint-sh/ast-services': minor
---

Add `createEditor(text, options?)`, the codemod primitive: it parses once and returns `{ ast, replaceNode, insertBefore, apply }`, applying AST-aware edits as text patches so everything outside the edited node ranges (comments, spacing, CRLF, multibyte characters) is preserved exactly. Ranges are UTF-16. Edits are placed by position: adjacent edits both apply, inserts at one position keep call order, and overlapping edits make `apply()` throw `EditOverlapError`. A node from a different parse is rejected with `ForeignNodeError`, and a non-node argument with `InvalidNodeError`. Here-document bodies are edited without their closing delimiter. The result is not re-parsed.
