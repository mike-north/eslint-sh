---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Give custom rules access to the original sh-ast syntax and its token positions. `sourceCode.getSyntax(node)` returns the sh-ast record a lint view node was parsed from, including the token positions the view leaves out, such as `BinaryCmd.OpPos`. It returns `undefined` for auxiliary views and for objects that did not come from the parser. `sourceCode.getViewNode(record)` maps a record of the file's original parse back to its view node. `sourceCode.getIndexFromSyntaxPos(pos)` and `sourceCode.getLocFromSyntaxPos(pos)` convert an sh-ast byte position into the UTF-16 index and one-based location ESLint uses, so a rule can report on an operator such as `&&`. They throw `RangeError` for invalid, recovered or overflowed positions, and for offsets that are not a character boundary of the file, instead of rounding. The returned records are shared by every rule linting the file and must not be modified. The custom-rule tutorial has a new step, "Report on an operator", with a tested example.
