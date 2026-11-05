---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Report a clear parsing error, instead of `Maximum call stack size exceeded` or an aborted ESLint run, for shell files too deep for the parser or for command analysis. eslint-sh now checks a file before parsing it, including forms the parser's own check missed: `${#x}` hiding the rest of a line, `${…}` nested inside double quotes or heredocs, array subscripts, `let` arguments, and long chains (`2**2**…`, `a=a=…`, `a?1:a?1:…`, `1+1+…`, `- - -1`, `elif` branches, repeated `time` or `coproc`).

**Behaviour change on input that used to lint:** these are now fatal parsing errors for that file, whatever rules are on:

- More than 3,000 consecutive comment lines in a run. Break the run with a statement such as `:`. A parser that has already handled a deep file in the same process overflows on a run of about 7,700, so longer runs could fail or pass depending on what was linted first.
- More than 500 arithmetic operators in one expression, `elif` branches on one `if`, or `!`, `time` or `coproc` prefixes or function headers on one command.
- A file whose nesting passes the 500 levels command analysis supports, such as about 500 `elif` branches. With a rule that analyzes commands, such a file used to end the whole ESLint run, so later files were never linted. It now fails on its own. A file like this used to lint if no enabled rule analyzed commands, and is now refused either way.

If the parser still runs out of stack, the message names the cause. The parser can crash on later files after that, so eslint-sh then parses no more files in that process: each later file gets a fatal message naming the file to fix, and they stop being linted until that is done.
