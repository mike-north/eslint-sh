---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Updated the npm description and README taglines to describe what ships today: shell script
parsing and syntax-error reporting for ESLint, with custom-rule authoring over a typed shell
AST. Previously the tagline read "Lint your shell scripts with ESLint", which could be misread
as promising built-in lint rules that are not implemented yet. Added a short Roadmap note to
each README indicating that built-in lint rules and shared configs are planned.
