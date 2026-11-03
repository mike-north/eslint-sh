---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add first-class printed fixes. `sourceCode.getEditableSyntax(node)` returns an independent copy of a view node's original sh-ast record (an ordinary `structuredClone`, the copy sh-ast supports), so a rule can edit syntax without re-parsing the file or touching the records other rules read. `sourceCode.getPrintedReplacement(node, edited, options)` prints the edited copy with `printSync` and returns `{ range, text }` for `fixer.replaceTextRange`: `node.range`, or the whole file for a `File` root. It throws `TypeError` for a root `printSync` cannot print and for output that is not valid UTF-8. A `Stmt` root keeps its `;` terminator and leaves out its own comments, so the text matches the statement's range. Printed text starts at column 0, so replacing a multi-line nested root keeps its meaning but may change its formatting; `Word` and `WordPart` roots give surgical fixes. The custom-rule tutorial has a new step, "Printed fixes", with a tested example that rewrites backtick command substitution to `$(…)`.
