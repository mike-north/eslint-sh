---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Keep `sh/prefer-local` diagnostics and leave scope changes to the script author. Recognize GNU `env -S` interpreters after `--argv0`, short option clusters, and expansions that leave option or assignment boundaries fixed. Reject ambiguous or unusable option operands, including unset names containing a literal `=`, and invalid signal requests. Keep unused-declaration diagnostics enabled after Bash variable-only `unset` and Zsh `disable -f` without operands.

Recognize a bare GNU `env` interpreter path containing spaces as one operand. Use the edited line's terminator for strict-mode fixes and for TTY guard and declaration split suggestions, and keep inserted carriage returns out of shell tokens.

Read the physical env shebang up to its first LF or NUL. Preserve blanks before NUL and pass embedded carriage returns to the split-string reader. Validate a split-string suffix after an expansion that can make an adjacent hash literal.

Preserve a carriage return in a direct interpreter path before an optional argument on a CRLF shebang line.

Refuse printed replacements that change carriage-return positions in the replaced text. Recognize a GNU `env -S` interpreter when a disappearing option argument leaves every option reading with the same usable executable.
