---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Report a clear parsing error, instead of `Maximum call stack size exceeded`, for shell files that nest too deeply for the parser. eslint-sh now checks the nesting before parsing, including forms the parser's own check missed: `${#x}` hiding the rest of a line, `${…}` nested inside double quotes or heredocs, array subscripts, `let` arguments and long arithmetic chains (`2**2**…`, `a=a=…`, `a?1:a?1:…`). A file with more than 10,000 consecutive comment lines is now refused too, with a message saying how to fix it. Such a file could already overflow the parser somewhere above about 16,000 lines, depending on the caller's stack. If the parser still runs out of stack, the message names the cause. The check refused none of the roughly 6,200 shell scripts from 21 open-source projects that parse today.
