# `sh/no-masked-exit-status`

Disallow `local`, `declare`, `typeset`, `export` and `readonly` with a value taken from a command substitution, because the builtin's exit status replaces the command's.

| Configs          | Fixable                                   | Languages |
| ---------------- | ----------------------------------------- | --------- |
| `agent-authored` | suggestions (split into two statements) | `sh/sh`   |

Project wrapper facts are shared through
`settings: { sh: { transparentWrappers: ['with-retry'] } }`. This rule follows
those wrappers and the shared network wrapper; see [shared transparent wrappers](../transparent-wrappers.md).

## Rule details

`local x=$(cmd)` runs `cmd`, then runs `local`, and the statement's exit status is the status of
`local`, which succeeds. A failing `cmd` therefore does not stop a script under `set -e`, and in
`local x=$(cmd) && next` the `next` runs anyway. `export X=$(cmd)`, `readonly X=$(cmd)`,
`declare x=$(cmd)` and `typeset x=$(cmd)` behave the same way. This is the most common way a
script that sets `set -euo pipefail` still swallows a failure, which is why
[`require-strict-mode`](./require-strict-mode.md) alone does not close the hole.

The rule reports a `local`, `declare`, `typeset`, `export` or `readonly` operand of the form
`name=value` whose value contains a command substitution, `$(…)` or backticks. The substitution
can be the whole value, part of a larger word (`export DIR=/opt/$(basename "$p")`), inside double
quotes, or inside a parameter expansion (`"${y:-$(z)}"`, `${y:$(n):1}`, `${a[$(i)]}`) or an
arithmetic expansion (`$(( $(count) + 1 ))`). In a plain assignment a failing substitution in any of
those places fails the assignment, so `set -e` stops the script in Bash, dash, zsh and ksh93; behind a
declaration builtin none of them does. The rule reads the builtins behind
`builtin` and `command` too. It reports once per operand, on the operand, and the message names the
builtin and the variable.

What the rule does not report:

- A value with no command substitution: `local x=$y`, `local x="${y:-z}"`, `local n=$((a + b))`.
- A declaration with no value: `local x`, `export X`, `readonly X`.
- A plain assignment: `x=$(cmd)`. Its exit status is the command's.
- The split forms: `local x; x=$(cmd)` and `X=$(cmd); export X`. `export X; X=$(cmd)` is not reported
  either, but it exports the old value to the command, which the original did not.
- A process substitution used as a value (`local p=<(cmd)`). It expands to a path, so there is no
  status to lose.
- An array value (`local -a a=($(cmd))`). shellcheck does not report SC2155 for it either.

**On purpose, and noisy for some code.** `export PATH="$(dirname "$0"):$PATH"` is reported. The
substitution's failure is hidden there like anywhere else, and the split
(`PATH="$(dirname "$0"):$PATH"` then `export PATH`) is safe because `export` creates no scope. To quiet
it, split the line as suggested, add an ESLint disable comment for the line, or set
`builtins: ["local"]` to stop checking `export`, `readonly`, `declare` and `typeset`.

The corpus the rule was measured on shows how much of the output is worth acting on. Of 40 evenly
spaced reports in eight open-source projects, 25 were real masked failures (`mktemp`, `get_*`
functions, `cd … && pwd`, `docker ls`) and 15 were low value: a `date`, a `$(cat)`, a command ending
in `|| true`, or a pipeline whose last stage already decides the status (`… | awk`, `| wc -l`). So
about one report in three is a correct finding that you may not want to fix. That is
the same noise as shellcheck's SC2155, which the rule matches on the shared constructs. In
`agent-authored` the rule is an `error`, because the preset's contract is that a failure stops
the script. A team that wants a gentler start can set it to `warn`, or use `onlyWithErrexit`, which
drops the findings in files and functions where errexit is not on.

**Suggestion.** There is no autofix. Splitting the declaration changes behavior on purpose: under
`set -e` a failure of `cmd` now stops the script. The editor suggestion declares the names first
and assigns each substituted one in its own statement. It keeps the builtin's flags, the
indentation and a trailing comment.

<!-- transform: {"kind": "suggestion"} -->

```sh
f() {
  local -i n=$(count) # lines
}
# becomes
f() {
  local -i n
  n=$(count) # lines
}
```

With several operands, every name is declared first and then each substituted one is assigned:
`local APP="" REMOTE="$(fn-get-remote)" HOST=""` becomes `local APP="" REMOTE HOST=""` followed by
`REMOTE="$(fn-get-remote)"`. `export` goes the other way, because exporting first would give the
command the old value in its environment: `export X=$(cmd)` becomes `X=$(cmd)`, `export X`. When the
declaration forbids a later assignment (`readonly`, or `-r`),
the suggestion assigns first and makes the variable read-only afterwards:
`declare -r x=$(cmd)` becomes `declare x`, `x=$(cmd)`, `readonly x`.

The suggestion is withheld where the split would not mean the same thing, and the report stays:

- The value reads a name that the split moves before it. For `local`, `declare` and `typeset`
  inside a function that includes the variable itself: `local P=$(echo "$P" | cut -d. -f1)`
  would read the new, empty local after the split. `export PATH="$(…):$PATH"` is safe to split,
  because `export` creates no new scope. For every builtin it also includes the other operands of
  the same declaration. Any mention of such a name in the value counts, because a command can read a
  variable by name. An unresolved operand can name it too, as in `local x=$(test -v "$key" && echo set)`.
  `local x=$([ -v x ] && echo set)`, `local x=$(declare -p x)` and
  `export A=1 B=$(printenv A)` are withheld. So can an unrelated word, as in
  `local name=$(git config user.name)`. Under `-i` the builtin evaluates each value as arithmetic,
  so this reaches the values without a substitution too: `local -i a=$(cmd) b=a+1` is withheld. So
  does `export`, which runs after the assignments: `export A=$(cmd) B=$A` is withheld. **Limit:** a
  command that dumps every variable names none of them, so `local n=$(declare -p | wc -l)` and
  `local n=$(set | wc -l)` keep their suggestion and see one more variable after the split.
- A scoped declaration of a variable the shell or its commands consult, such as `PATH`, `IFS`, `HOME`,
  `LANG`, `TERM`, `PWD` or `TMPDIR`. `local PATH; PATH=$(cmd)` empties `PATH` first, so `cmd` is not found.
  **Limit:** any other exported variable can be read by a command too, and that is not visible in the
  script: after `export X=1`, a command in `local X=$(cmd)` that reads `X` sees a different environment
  once the line is split. The same goes for `export A=$(c1) B=$(./tool)` when `A` is already exported:
  `./tool` sees the new `A` after the split, and the old one before it.
- The value runs code the rule cannot read, and that code could read a name the split declares
  earlier. That means the substitution runs `eval`, `source` or `.`, a command whose name is not
  static (`$($cmd)`), or a function defined in the same file:
  `g() { echo "$x"; }; f() { local x=$(g); }` is withheld, as is `local y=1 x=$(g)` when `g` reads
  `y`. This applies where the split changes what is visible: `local`, `declare` or `typeset` inside a
  function, a declaration with several operands, or one with any flag. A lone `export x=$(g)` keeps
  its suggestion. **Limit:** a function defined in another file, such as one from a script that
  is sourced, cannot be seen, so the rule cannot tell that a call to it reads the variable. The
  suggestion may then change what that function sees. Read a suggestion before applying it.
- The statement has prefix assignments, as in `A=1 export x=$(cmd)`. The replacement covers the
  whole command and would delete them.
- A flag changes what the split means or is not valid with an assignment. `declare -g x=$(cmd)`
  writes the global, while the split writes the nearest local, so any `-g` is withheld (`-gx` too).
  `local -x x=$(cmd)` would export the name to the command before it runs, so `-x` is withheld. After
  `declare -n r`, the assignment in the split writes through `r` where the original rebinds it, so
  `-n` is withheld on `local`, `declare` and `typeset`.
  `-f`, `-F`, `-p` and flags the builtin does not have (`export -x`) are withheld as well, so the
  suggestion never turns an error into an assignment. `local` outside a function is an error and
  is also withheld. The flags kept are `-a -A -i -l -r -t -u` (`-n` for `export`).
- The declaration is not a standalone statement: part of an `&&`/`||` list or a pipeline (including
  `[[ … ]] && local x=$(cmd)`), an `if` or `while` condition, negated, in the background, or
  redirected.
- The builtin is reached through `builtin` or `command`.
- An operand is an append (`x+=$(cmd)`) or has a subscript (`a[1]=$(cmd)`), or `readonly` has flags.

**Limit:** Splitting a declaration such as `export` or `readonly` can move a trailing carriage return from the value to the name used by the builtin.

Under `dialect: "posix"` the parser has no declaration clause and reads `local x=$(cmd)` as an
ordinary command; the rule reads it the same way and offers the same suggestion. Otherwise the rule
does not depend on `languageOptions`.

## Options

| Option            | Type       | Default                                                 | Effect                                                                                                                                                                                               |
| ----------------- | ---------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onlyWithErrexit`  | `boolean`  | `false`                                                 | Report only where `errexit` is known to be on (below). |
| `allowShebangOnly` | `boolean`  | `false`                                                 | With `onlyWithErrexit`, count options on the shebang line (`#!/bin/bash -e`, `#!/bin/sh -e`, `#!/usr/bin/env -S bash -e`) as enabled. Uses the shared shebang parser. This rule retains its own sequential-state policy; [`require-strict-mode`](./require-strict-mode.md) uses the shared prologue setting. |
| `builtins`         | `string[]` | `["local", "declare", "typeset", "export", "readonly"]` | Which declaration builtins to check, for example `["local"]` for teams that accept `export X=$(…)` at the top level. |

**Where `errexit` is on.** The rule reads the plain top-level `set` statements (`set -e`,
`set -euo pipefail`, `set -o errexit`, `set +e`) in order, with the same reading
`require-strict-mode` uses for each one. A statement is checked when they leave `errexit` on
before it. So `export x=$(cmd)` followed by `set -e` is not checked, and a `set -e` after five
statements counts for the code after it. Unlike `require-strict-mode` there is no five-statement
window, because the order is tracked. A function body is read at the point where it is defined, so
`set -e` before `f() { … }` covers `f`.

`allowShebangOnly` is off by default for the reason it is off in the shared prologue definition: options on the
shebang line apply only when the script is run directly, and `bash script.sh` ignores them. Turn it
on if your scripts are always executed directly.

Under `dialect: "bats"` a statement written directly in an `@test` body, or directly in a top-level
`setup`, `teardown`, `setup_file` or `teardown_file` function, counts as on, because bats runs
those bodies with `errexit` on, until the body runs `set +e`. This is the reading `no-unchecked-cd`
uses. A declaration nested deeper in an `@test` (inside an `if` or a loop) falls back to the
file-level reading, so it is not checked.

What is not tracked: a `set` inside a function, a `{ … }` group, a condition or a loop; `set -e` in a
file that is sourced; `errexit` given on the command line (`bash -e script.sh`, `sh -e`); and a
`set -e` or `set +e` between the definition of a function and a call to it. So
`f() { local x=$(cmd); }; set -e; f` is not checked. A function called on the left of `||` runs with
`errexit` off, which is not followed either, so `set -e; f() { local x=$(cmd); echo ok; }; f || g` is
reported.

`onlyWithErrexit` does not apply where the script reads the status explicitly, because there the
status is always the builtin's. Those positions are the left side of `&&` or `||`, the right side of
one that is itself read (so `true && export x=$(false) && echo c` reports the `export`), and the last
command of an `if`, `elif`, `while` or `until` condition, including the middle of an `&&` chain
inside that condition (`if a && export x=$(false); then`). They are reported in every file. Status
read further away is not followed: the caller of a function (`f || echo failed`), the last command
of an `if` or `case` body, or a later `$?`.

```js
// eslint.config.js
{
  rules: {
    'sh/no-masked-exit-status': ['error', { onlyWithErrexit: true, builtins: ['local'] }],
  },
}
```

## Examples

### Incorrect

<!-- example: {"findings": 6, "messageIds": ["maskedExitStatus", "maskedExitStatus", "maskedExitStatus", "maskedExitStatus", "maskedExitStatus", "maskedExitStatus"]} -->

```sh
f() {
  local image=$(get_image "$1")    # reported: local's status replaces get_image's
  local dir="$(dirname "$1")" ver=1 # reported: the quoted form too
  declare -r token=$(read_token)   # reported: -r does not help
}
export LE_DIR="$(echo "$2" | sed 's|/$||')" # reported: export
readonly N_CACHE="$(mktemp -d)"             # reported: readonly
[ -n "$x" ] && export Y=`date`              # reported: backticks, after &&
```

### Correct

```sh
f() {
  local image dir
  image=$(get_image "$1")      # the assignment keeps get_image's status
  dir=$(dirname "$1")
  local n=$((1 + 2)) y=$z      # no command substitution
  local -a files=($(ls))       # array values are not reported
  local p=<(sort file)         # a process substitution is a path
}
LE_DIR=$(pwd); export LE_DIR
readonly VERSION=1.2
```

## When not to use it

Turn the rule off, or set `onlyWithErrexit`, for scripts whose failures are never meant to stop
them and where the declaration idiom is accepted house style. `builtins: ["local"]` suits teams that
accept `export X=$(…)` at the top level and only want function variables split.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports this construct as SC2155 ("Declare and assign separately to avoid masking return
values") and offers no fix for it. The rule exists anyway for three reasons. `require-strict-mode`
makes `set -euo pipefail` a contract, and this construct is the most common way a script that
honours the contract still swallows a failure, so `agent-authored`, which requires strict mode,
closes the hole. eslint-sh can offer the split as an editor suggestion, which shellcheck cannot. And
`onlyWithErrexit` and `builtins` limit the policy to the files and builtins where the status matters.

It is not enabled in `recommended`, which is meant to run beside shellcheck, because the two would
report the same line twice. Where both run, disable SC2155 or this rule. The two agree on scalar
values for all five builtins. The rule reports more than shellcheck 0.11.0 in three places: a
substitution inside a parameter expansion operand, a substring offset, an array subscript or an
arithmetic expansion (`local x="${y:-$(cmd)}"`, `local n=$(( $(cmd) + 1 ))`), which shellcheck does
not look into although real shells mask their status the same way, and `local -r x=$(cmd)` or
`declare -r x=$(cmd)`, which shellcheck exempts. The rule's
suggestion handles the second by assigning first and then running `readonly`. It also reads the
`builtin` and `command` forms, and honours neither a `# shellcheck disable=SC2155` directive nor
`.shellcheckrc`; use an ESLint disable comment instead.
