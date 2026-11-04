---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

CRLF scripts now lint like their LF equivalents. The parser keeps the `\r` of a `\r\n` line ending as part of whatever ends the line, so a line-final word or unbraced `$var` used to carry it: `sh/quote-expansions` printed `` `$z\r` `` and suggested `ls "$z\r"`, report ranges ran one column long, and static word text read `ls\r`, so `# uses: ls` did not declare an `ls` at the end of a CRLF line and `--password=` at a line end counted as a non-empty value. The language now ends such a node's range before the `\r`, drops it from view `Lit` values and comment text, and drops it from the static text that `resolveWord`, `resolveWordText`, `getCommandName`, `resolveInvokedCommand` and `getCommandSites` return, so every rule sees the LF result. A `\r` that is part of the word itself (`$'a\r'`) is kept. In CRLF files, `sh/require-tty-guard`'s suggestion now wraps a multi-line statement with CRLF line breaks, and `sh/quote-expansions` prints a multi-line expansion with `\n` line breaks in its message.
