---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`ShellSourceCode.getLocFromIndex` and `getIndexFromLoc` now count from the start of the text. Before, they counted from where the root node starts, which is the first statement or comment. Any leading blank lines or indentation shifted every location they returned, and `getIndexFromLoc` rejected lines after the last statement. This moves `sh/no-unused-declarations` reports for indented `# uses:` lines, or for lines after a leading blank line, onto the declared name. Before the fix, those reports pointed columns or lines past it. `sh/compat/no-pipe-all` and `sh/compat/no-case-fallthrough` reports in such files move too. Custom rules that call either method get the same correction.
