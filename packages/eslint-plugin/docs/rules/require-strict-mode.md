# `sh/require-strict-mode`

Require a script to turn on its strict-mode shell options (`set -euo pipefail` by default, or
`set -eu` for POSIX `sh`) within its first few statements.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `recommended`, `agent-authored` | autofix | `sh/sh` |

## Rule details

A script without strict mode keeps going after things fail. A command that fails, a variable that
was never set, or a failed stage in the middle of a pipeline does not stop the script, so one
failed step turns into wrong output or a damaged state further down. This rule enforces the policy
once, at the top of the file: by default `errexit` (`-e`), `nounset` (`-u`) and `pipefail` must be
on within the first 5 statements. Under the `posix` dialect, the default leaves out `pipefail` (see
[Dialects](#dialects)).

The rule checks the **set of options turned on**, not the literal text. All of these satisfy the
Bash default:

```sh
set -euo pipefail
set -o errexit -o nounset -o pipefail
set -e; set -u; set -o pipefail
set -ue -o pipefail
```

How the rule reads the file:

- **Statements, not lines.** The window counts top-level statements from the top of the file.
  Comments and blank lines are not statements, and `set -e; set -u` on one line is two
  statements.
- **Order matters.** Statements in the window apply in order, and the rule checks which options
  are on after the last one. A `set +e` (or `set +o errexit`) in the window turns `errexit` off
  again, so the file is reported unless a later statement in the window turns it back on. A
  `set +e` after the window is not checked. Turning `errexit` off around one command later in the
  script is a common, deliberate pattern.
- **Only plain top-level `set` commands count.** A `set` in a subshell, a pipeline, or a background
  job (`set -e &`) runs in a child process and never changes the script's options. A `set` inside a
  function, an `if`, a loop, a `{ …; }` group or an `&&`/`||` list does not count either, even
  though the shell may apply it there. The rule reads only plain top-level statements, so put the
  prologue on its own line.
- **Arguments must be static.** The rule reads `set`'s arguments as the shell does: flag clusters
  (`-eu`, `+e`), `-o name` / `+o name`, and an `o` inside a cluster (`-euo pipefail`) that takes the
  next word as an option name. `--` and the first argument that is not a flag end the options. When
  an argument's value is only known at run time (`set -e "$flags"`), the rule stops reading that
  `set` command there. Options turned on before that argument still count.

The report is placed at line 1, column 1 and lists the required options that are not on.

**Autofix.** The fix inserts the prologue on its own line right after the shebang, or at line 1 when
the file has no shebang:

<!-- transform: {"kind": "fix"} -->

```sh
#!/bin/bash
cd "$1"
# becomes
#!/bin/bash
set -euo pipefail
cd "$1"
```

The prologue uses the body’s line ending. With CRLF, the fix adds a trailing `#` so the shell
reads the carriage return as comment text. The fix is
offered only when inserting the prologue would satisfy the rule. For example, `set -e` followed by
`set +e` in the window is reported with no fix, because the `set +e` would turn `errexit` off
again. Decide what that `set +e` is for, then edit the file by hand.

### Dialects

When `requiredOptions` is not configured, the required prologue depends on `languageOptions.dialect`:

| `dialect`                                    | Default prologue    |
| -------------------------------------------- | ------------------- |
| `bash` (the default), `bats`, `mksh`, `zsh`  | `set -euo pipefail` |
| `posix`                                      | `set -eu`           |

`pipefail` became part of POSIX only in POSIX.1-2024, and older `dash` and BusyBox `ash` builds
still reject `set -o pipefail`. An autofix that inserted it would break a working `#!/bin/sh` script
on those shells, so under `posix` the default requires and inserts only `set -eu`. A `posix` file
may still turn `pipefail` on; the rule just doesn't require it.

Configured `requiredOptions` always win, whatever the dialect. To require `pipefail` in POSIX scripts too,
configure it (see below).

The dialect comes from `languageOptions`, not from the shebang. A `#!/bin/sh` file linted under the
default `bash` dialect gets the `set -euo pipefail` default. That mismatch is reported at the
shebang by [`sh/shebang-matches-dialect`](./shebang-matches-dialect.md); set
`languageOptions.dialect` to `posix` for such files so the `pipefail` note above does not apply.

## Options

This rule takes one options object:

- `requiredOptions` (`string[]`, dialect-aware default above): a nonempty list of unique
  long option names from the supported `set -o` domain (`errexit`, `nounset`, `pipefail`,
  `noclobber`, …). ESLint rejects strings, empty lists, duplicates, unknown names and short
  aliases as configuration errors. The autofix always builds a `set` command from this list:
  options with a one-letter flag go into one cluster in list order, the first long-only option
  follows that cluster with `o`, and any others follow as `-o <name>`.

    <!-- transform: {"kind": "fix", "options": {"requiredOptions": ["errexit", "nounset", "pipefail"]}} -->

    ```sh
    echo hi
    # becomes
    set -euo pipefail
    echo hi
    ```

    <!-- transform: {"kind": "fix", "options": {"requiredOptions": ["errexit", "nounset"]}} -->

    ```sh
    echo hi
    # becomes
    set -eu
    echo hi
    ```

### Shared prologue definition

Both this rule and [`sh/no-unchecked-cd`](./no-unchecked-cd.md) read
`settings: { sh: { strictModePrologue: { allowShebangOnly: false, withinStatements: 5 } } }`.
These fields are shared settings, not rule options. Only an absent value uses defaults;
malformed objects, unknown fields, non-boolean flags and non-positive or non-integer windows
throw a configuration error naming the shared binding when either rule loads for a file.

- `withinStatements` (integer ≥ 1, default `5`): how many top-level statements from the top of the
  file the prologue may take to appear.
- `allowShebangOnly` (`boolean`, default `false`): when `true`, options passed to the shell on the
  shebang line count as turned on, so a shebang alone can satisfy the rule. Shebang options combine
  with `set` statements in the window. Only spellings the operating system passes to the shell as
  written are read:
  - `#!/usr/bin/env -S bash -euo pipefail`: `env -S` splits the rest of the line into words, so
    the rule reads the resulting shell arguments. This also handles GNU env options before the
    shell, unambiguous long-option abbreviations, and nested splits of static arguments.
    An unquoted carriage return in a split string separates arguments like a space.
  - `#!/bin/bash -eu`: the kernel passes everything after the interpreter as **one** argument, so
    exactly one flag word is read. `#!/bin/bash -e -u` arrives as the single argument `-e -u`,
    which the shell rejects, so it counts as nothing.
  - `#!/usr/bin/env bash -e` counts as nothing. Without `-S`, Linux passes `bash -e` to `env` as
    one command name.

  It is off by default because shebang options are ignored when the script is run as
  `bash script.sh`, so a `set` line is the only prologue that applies however the script is
  started.

Relative interpreters such as `#!env -S bash -eu` receive no credit. Neither does
`#!/usr/bin/env --split-string bash -eu`: GNU env rejects the space-separated long
option when invoked through a kernel shebang. GNU's equals form
`#!/usr/bin/env --split-string=bash -eu` receives credit; macOS env does not support that long
option. Use an absolute env path and `-S` for both systems. A carriage return retained in a
direct shell flag or inside a quoted split-string flag is passed as part of the argument.
The rule validates the startup options when the executable is named `bash` or `dash`. Bash accepts
options such as `--posix` before short flags and `-O extglob` alongside them. A rejected flag,
such as `-B` in a dash cluster, invalidates the startup options. The rule credits Bash and dash
flags when the shell selects the script path appended by the kernel. An earlier script operand,
a command string selected by `-c`, or standard input selected by `-s` supplies different input.
The startup tables follow Bash 5.3, dash 0.5.12 with `pipefail` support, ksh93, mksh, and Zsh 5.9.
Each table uses the shell's own option spellings. For example, Zsh uses `-F` for `noglob` and
accepts `-C` and `-o noclobber` for `noclobber`. Accepted switches unrelated to the required
options preserve startup credit while the reader continues checking input selection.
Ksh93, mksh, and Zsh consume the attached name in `-opipefail` or `+opipefail`. Bash and dash
require a separate name after the cluster. Ksh93 uses `--name` for standalone long options.
Zsh also accepts `+-name` to reverse the named option.
Zsh's `sh_option_letters` switch selects its alternate letters for the remaining flags.
For `sh` and other interpreter names without a dedicated table, the reader uses a conservative
subset and still requires the kernel-appended script to be the input.
For Bash, dash, and Bash- or dash-style `sh`, a lone `+` allows option parsing to continue.
In ksh, mksh, and zsh, it ends option parsing, as a lone `-` does in all of these shells.
In ksh93, a lone `+` or `-` also clears `xtrace` and `verbose`.
An operand after an option terminator still selects a different script.
For dash-style `sh -euV` or `sh -euI`, the preceding portable flags count if the remaining
arguments are valid and keep this file as input. The Bats runner uses its own argument grammar.
The reader gives neither `vi` nor `emacs` startup credit for scripts. A quoted expansion can
supply the single filename after Bash's `--rcfile` or `--init-file` in a noninteractive invocation.

```js
// eslint.config.js
{
  settings: { sh: { strictModePrologue: { allowShebangOnly: false, withinStatements: 5 } } },
  rules: {
    'sh/require-strict-mode': ['error', {
      requiredOptions: ['errexit', 'nounset', 'pipefail'],
    }],
  },
}
```

For POSIX `sh` scripts that only run on shells with `pipefail` support, and should require it:

```js
// eslint.config.js
{
  files: ['**/*.sh'],
  languageOptions: { dialect: 'posix' },
  rules: {
    'sh/require-strict-mode': ['error', { requiredOptions: ['errexit', 'nounset', 'pipefail'] }],
  },
}
```

## Examples

### Incorrect

<!-- example: {"findings": 1, "messageIds": ["missingStrictMode"]} -->
```sh
#!/bin/bash
# reported: no strict-mode options are turned on
cd "$1"
rm -rf build
```

<!-- example: {"findings": 1, "messageIds": ["missingStrictMode"]} -->
```sh
#!/bin/bash
# reported: pipefail is not turned on
set -eu
```

<!-- example: {"findings": 1, "messageIds": ["missingStrictMode"]} -->
```sh
#!/bin/bash
# reported: the set +e in the window turns errexit off again (no autofix)
set -euo pipefail
set +e
```

<!-- example: {"findings": 1, "messageIds": ["missingStrictMode"]} -->
```sh
#!/bin/bash
# reported: a set inside a function doesn't apply to the script's top level
main() { set -euo pipefail; }
main "$@"
```

### Correct

```sh
#!/bin/bash
set -euo pipefail
cd "$1"
```

```sh
#!/bin/bash
# the options may be spread over statements and spelled long-form
set -e
set -o nounset -o pipefail
```

```sh
#!/bin/bash
# errexit is off for one command and back on inside the window
set -euo pipefail
set +e
grep -q pattern file
set -e
```

<!-- example: {"dialect": "posix"} -->
```sh
#!/bin/sh
# with languageOptions: { dialect: 'posix' } and no configured requiredOptions
set -eu
```

## When not to use it

Turn this rule off if your project does not hold the strict-mode policy. For example, you may have
scripts that handle every error explicitly, or files that are sourced into another shell rather
than run, where a `set -e` would change the caller's shell. For a few files that are meant to be
lenient, disable it with a directive comment or a `files`-scoped config entry instead.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no check that requires strict mode. It warns about the _consequences_ of not
having it, case by case. For example, SC2164 flags a `cd` whose failure isn't handled, and SC2155
flags a `local x=$(cmd)` that hides the command's exit status. This rule enforces the _policy_
that prevents that whole class of problem, once, at the top of the file, which shellcheck's
per-construct checks cannot express.
