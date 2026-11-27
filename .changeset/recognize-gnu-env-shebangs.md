---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Recognize GNU env long-option abbreviations, nested static split strings, and empty environment assignment names in shebangs. Report bare CRLF interpreter names and read strict-mode flags from the shell arguments that GNU env produces, including flags after an unquoted carriage return.

Validate Bash and dash startup options separately, including Bash's `-O` and leading `--posix`. Preserve both readings of a conditional comment in a split string, merge equivalent nested split states, and withhold recognition when an expanded unset name can make GNU env fail. Display the offending carriage return as `\r` in the shebang diagnostic.

Keep strict-mode flags before an unknown startup option when the interpreter is named `sh` or another shell without a dedicated option table.

Withhold shebang strict-mode credit when Bash or dash reads an explicit script operand before the linted file's path.
