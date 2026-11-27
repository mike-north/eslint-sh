---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Recognize GNU env long-option abbreviations, nested static split strings, and empty environment assignment names in shebangs. Report bare CRLF interpreter names and read strict-mode flags from the shell arguments that GNU env produces, including flags after an unquoted carriage return.

Validate Bash and dash startup options separately, including Bash's `-O` and leading `--posix`. Preserve both readings of a conditional comment in a split string, merge equivalent nested split states, and withhold recognition when an expanded unset name can make GNU env fail. Display the offending carriage return as `\r` in the shebang diagnostic.

Add startup credit for generic `sh` when Bash and dash agree. Keep the legacy flags when the startup readings disagree, including `sh -euV` when `sh` resolves to dash.

Withhold shebang strict-mode credit when Bash or dash reads an explicit script operand before the linted file's path.

Validate startup flags and input selection for other shell names, and escape retained trailing whitespace in interpreter diagnostics. Merge superseded GNU env directory choices to bound work across nested splits. Recognize static Bash strict flags after a guaranteed noninteractive rcfile argument.

Preserve startup credit around lone plus and minus arguments according to the interpreter's option handling. Share startup argument suffixes across GNU env readings to avoid copying them at every nested split.

Bound GNU env shebang analysis by the original argument length, with a minimum work budget that covers attached split nesting in a 256-byte Linux shebang.

Credit native startup options for ksh93, mksh, and Zsh, including Zsh's `-C`, `-a`, and their `-o` forms. Preserve earlier startup flags across accepted switches that leave them intact and still select the linted script.

Read attached startup option names such as mksh's `-opipefail` and distinguish ksh93's `+-` short clusters from Zsh's signed long options.

Grant startup credit from a closed grammar per shell. Preserve the original reader’s credit for unknown startup spellings, including Zsh option-name variants and restricted-mode reversal. Withhold credit when GNU env overrides argv0, when the shell rejects restricted-mode reversal or invalid option names, and when Korn shells clear privileged mode. Preserve named dash editing-mode credit.
