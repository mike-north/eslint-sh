---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

The plugin now parses shell scripts via the `sh-ast` registry dependency (a standalone,
mvdan/sh-backed parser package) instead of an in-repo parser. `sh-ast@0.1.0` carries normalizer
fixes not present in the previous in-repo copy — most notably, loop bodies (`for`/`while`) are
now correctly populated and traversed, so rules that visit inside a loop body will now see those
nodes. The public `ShellLanguage`/`ShellSourceCode` surface, node type names, and normalized AST
shape are unchanged.
