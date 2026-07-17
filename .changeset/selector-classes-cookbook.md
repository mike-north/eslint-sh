---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`ShellLanguage` now implements `matchesSelectorClass`, adding the six launch esquery selector
classes for selector-first rule authoring against shell trees: `:command` (`CallExpr`), `:loop`
(`ForClause`/`WhileClause`), `:conditional` (`IfClause`/`CaseClause`), `:expansion` (`ParamExp`/
`CmdSubst`/`ArithmExp`/`ProcSubst`), `:quoted` (`SglQuoted`/`DblQuoted`), and `:function`
(`FuncDecl`). A copy-paste selector cookbook ships alongside it at
`packages/eslint-plugin/docs/selectors.md`.
