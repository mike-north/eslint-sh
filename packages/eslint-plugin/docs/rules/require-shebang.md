# `sh/require-shebang`

Require line 1 of every shell file to be a shebang that runs a recognized shell.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `recommended`, `agent-authored` | autofix (missing shebang only) | `sh/sh` |

## Rule details

A script without a shebang runs under whichever shell happens to invoke it. A bash script
started as `sh deploy.sh`, or by a tool that defaults to `/bin/sh`, then fails in confusing
ways far from the real cause. A shebang makes the file's interpreter explicit.

This rule reads line 1 of the file and reports two problems:

- **`missingShebang`**: line 1 does not start with `#!`. A comment, a blank line, or
  whitespace before `#!` all count as missing. An empty file is missing a shebang too.
- **`unrecognizedInterpreter`**: line 1 is a shebang, but it does not run one of the
  recognized shells: `bash`, `sh`, `dash`, `ksh`, `mksh`, `zsh` or `bats`. Each one is
  accepted two ways:
  - by absolute path: `#!/bin/bash`, `#!/usr/local/bin/bash`, with any arguments after it;
  - through `env` named by absolute path: `#!/usr/bin/env bash`,
    `#!/usr/bin/env -S bash -e`. Use `-S` to pass options, `NAME=value` assignments,
    or shell arguments. Without it, `env` receives one command operand. A path such as
    `/opt/shell tools/bash` names Bash, while `bash -e` is a literal command name. In a Linux
    shebang, the argument delivered to `env` ends at LF or NUL. Blanks immediately before NUL
    remain part of the argument.
    Split-string forms support static quoting, escapes and comments, including `-vS` and
    nested splitting with `-S` or `--split-string`. GNU env restarts option processing after
    each split, keeping the effects of earlier options.
    GNU `env` options such as `--argv0=shell` and `--default-signal=PIPE` can precede the shell
    name. Unambiguous long-option abbreviations such as `--split-s=bash -e` are accepted.
    An ambiguous abbreviation such as `--ignore` leaves the interpreter unrecognized.
    Signal lists use Linux signal names, numbers, or GNU shell-status operands. An
    explicit disposition for `SIGKILL` or `SIGSTOP` is rejected unless a later bare disposition
    option replaces it. GNU env applies assignments containing a literal `=`, including
    `=yes` and `MODE${SUFFIX}=yes`. After option processing ends, a name made only of
    expansions, as in `-- ${NAME}=yes`, is also recognized as an assignment. While options
    are still being read, an expanded name at the start of a word can introduce another
    option, so the interpreter stays unrecognized. An expansion can fill an attached value,
    as in `--argv0=shell${SUFFIX}`. An expanded `--unset` value can contain an equals sign
    even inside quotes, so it leaves the interpreter unrecognized unless env clears the
    environment and skips unsetting.
    An unquoted expansion of a set variable, even an empty one, makes an adjacent `#` literal.
    An unset variable can instead make it start a comment that ends only the current split
    string. The rule checks both readings and recognizes the interpreter when they have usable
    options and agree on the executable operand.

  The space-separated long form `#!/usr/bin/env --split-string bash -eu` is reported:
  GNU env receives `--split-string bash -eu` as one option name and rejects it. GNU
  `--split-string=bash -eu` is accepted here, but macOS env does not support the long form;
  use `-S` across both systems.

  A relative interpreter such as `#!bash` or `#!env bash` is reported, because the kernel
  resolves it against the caller's working directory, not `PATH`.

A UTF-8 byte order mark before `#!` does not stop the shebang from counting.

The rule does **not** check that the shebang agrees with `languageOptions.dialect`.
`#!/bin/sh` in a file linted with `dialect: 'bash'` is accepted here. That mismatch belongs
to [`sh/shebang-matches-dialect`](./shebang-matches-dialect.md), so one problem is never reported under two rule names.

### Autofix

For `missingShebang`, the fix inserts one line above line 1. The interpreter comes from
`languageOptions.dialect`:

| `dialect`          | Inserted with `style: 'env'` | Inserted with `style: 'absolute'` |
| ------------------ | ---------------------------- | --------------------------------- |
| `bash` (default)   | `#!/usr/bin/env bash`        | `#!/bin/bash`                     |
| `posix`            | `#!/usr/bin/env sh`          | `#!/bin/sh`                       |
| `mksh`             | `#!/usr/bin/env mksh`        | `#!/bin/mksh`                     |
| `zsh`              | `#!/usr/bin/env zsh`         | `#!/bin/zsh`                      |
| `bats`             | `#!/usr/bin/env bats`        | `#!/bin/bats`                     |

The inserted line starts at byte zero and ends with LF, including in a CRLF file. The fix removes
a leading UTF-8 byte order mark and preserves the original body and its line endings. For an empty
file the fix produces exactly the shebang line and a newline.

`unrecognizedInterpreter` has no fix. The file names some other interpreter, and choosing a
shell for it is a decision for a person.

## Options

This rule takes one options object:

- `style` (`'env' | 'absolute'`, default `'env'`): how the autofix spells the shebang it
  inserts. `'env'` writes `#!/usr/bin/env <shell>`, which finds the shell on `PATH`.
  `'absolute'` writes `#!/bin/<shell>`. The option affects only the fix. Both spellings
  are accepted when checking a file.

Any other key, or any other `style` value, is a configuration error.

```js
// eslint.config.js
{
  rules: {
    'sh/require-shebang': ['error', { style: 'absolute' }],
  },
}
```

## Examples

### Incorrect

<!-- example: {"findings": 1, "messageIds": ["missingShebang"]} -->
```sh
echo "hello"            # line 1 is a command: missingShebang
```

<!-- example: {"findings": 1, "messageIds": ["missingShebang"]} -->
```sh
# Deploys the site.     # line 1 is an ordinary comment: missingShebang
echo "hello"
```

<!-- example: {"findings": 1, "messageIds": ["unrecognizedInterpreter"]} -->
```sh
#!/usr/bin/python3      # not a shell: unrecognizedInterpreter
```

<!-- example: {"findings": 1, "messageIds": ["unrecognizedInterpreter"]} -->
```sh
#!/usr/bin/env node     # env runs a non-shell: unrecognizedInterpreter
```

<!-- example: {"findings": 1, "messageIds": ["unrecognizedInterpreter"]} -->
```sh
#!bash                  # relative interpreter path: unrecognizedInterpreter
```

### Correct

```sh
#!/usr/bin/env bash
echo "hello"
```

```sh
#!/usr/local/bin/bash -euo pipefail
echo "hello"
```

```sh
#!/usr/bin/env -S bash -e
echo "hello"
```

```sh
#!/bin/sh
# Accepted even under dialect: 'bash'; see shebang-matches-dialect.
echo "hello"
```

## When not to use it

Files that are only ever sourced (`. ./lib.sh`, `source lib.sh`) are never executed, so their
shebang is never read. If your project keeps such libraries without a shebang, turn the rule
off for them with `files` or `ignores` in your config:

```js
// eslint.config.js
export default [
  {
    files: ['**/*.sh'],
    ignores: ['lib/**/*.sh'],
    rules: { 'sh/require-shebang': 'error' },
  },
];
```

The rule does not detect sourced libraries on its own.

## Limitations

- The rules model GNU coreutils 9.7 `env` on Linux. Other implementations such as uutils differ on
  numeric signals and option abbreviations. Re-splitting requires statically known input.
- The GNU env reader shares a work budget across all readings. It allows 64 work units per UTF-16
  code unit in env's original shebang argument, with a minimum of 1,048,576 units to cover
  nested splits within Linux's 256-byte shebang buffer. A much longer header with deeply nested
  splits can exhaust the budget. Exhaustion leaves the interpreter unrecognized and withholds
  shebang startup-option credit.
- The Linux kernel's shebang byte limit falls outside the model. Recognition uses physical
  LF or NUL, including when the argument contains a Unicode line separator.
- A bare CRLF shebang such as `#!/bin/dash` or `#!/usr/bin/env dash` reports
  `unrecognizedInterpreter`. Linux looks up `/bin/dash\r` directly in the first case and
  passes `dash\r` to GNU `env` in the second. The diagnostic escapes whitespace that Linux
  retains at the end of the header, such as `\r`, `\v`, `\f`, or `\u00a0`. A CR in the direct
  interpreter path before an argument also remains part of the path.
- Recognition identifies the executable operand. Executable lookup, working-directory
  availability, and what the interpreter does with its arguments depend on the runtime.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck's SC2148 ("Tips depend on target shell and yours is unknown") fires when a file has
no shebang and it cannot otherwise infer the shell. A `.bash`, `.bats` or `.ksh` extension,
a `# shellcheck shell=bash` directive or a `--shell` flag supplies that information and
silences SC2148. This rule requires the script itself to name its interpreter, so it still
reports a missing shebang in those files. It also autofixes the missing line from your configured
dialect.
shellcheck's SC1008 ("This shebang was unrecognized") overlaps `unrecognizedInterpreter`.
