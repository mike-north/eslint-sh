# `sh/no-masked-exit-status`

Disallow `local`, `declare`, `typeset`, `export` and `readonly` with a value taken from a command substitution, because the builtin's exit status replaces the command's.

| Configs          | Fixable                                   | Languages |
| ---------------- | ----------------------------------------- | --------- |
| `agent-authored` | suggestions (declare first, assign after) | `sh/sh`   |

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
quotes, or inside a parameter expansion (`"${y:-$(z)}"`). The rule reads the builtins behind
`builtin` and `command` too. It reports once per operand, on the operand, and the message names the
builtin and the variable.

What the rule does not report:

- A value with no command substitution: `local x=$y`, `local x="${y:-z}"`, `local n=$((a + b))`.
  A substitution nested inside an arithmetic expansion (`$((1 + $(cmd)))`) is not looked into.
- A declaration with no value: `local x`, `export X`, `readonly X`.
- A plain assignment: `x=$(cmd)`. Its exit status is the command's.
- The split forms: `local x; x=$(cmd)` and `export X; X=$(cmd)`.
- A process substitution used as a value (`local p=<(cmd)`). It expands to a path, so there is no
  status to lose.
- An array value (`local -a a=($(cmd))`). shellcheck does not report SC2155 for it either.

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
`REMOTE="$(fn-get-remote)"`. When the declaration forbids a later assignment (`readonly`, or `-r`),
the suggestion assigns first and makes the variable read-only afterwards:
`declare -r x=$(cmd)` becomes `declare x`, `x=$(cmd)`, `readonly x`.

The suggestion is withheld where the split would not mean the same thing, and the report stays:

- The value reads a name that the split moves before it. For `local`, `declare` and `typeset`
  inside a function that includes the variable itself: `local P=$(echo "$P" | cut -d. -f1)`
  would read the new, empty local after the split. `export PATH="$(…):$PATH"` is safe to split,
  because `export` creates no new scope. For every builtin it also includes the other operands of
  the same declaration. The rule does not follow function bodies called in the value.
- The declaration is not a standalone statement: part of an `&&`/`||` list or a pipeline (including
  `[[ … ]] && local x=$(cmd)`), an `if` or `while` condition, negated, in the background, or
  redirected.
- The builtin is reached through `builtin` or `command`.
- An operand is an append (`x+=$(cmd)`) or has a subscript (`a[1]=$(cmd)`), or `readonly` has flags.

Under `dialect: "posix"` the parser has no declaration clause and reads `local x=$(cmd)` as an
ordinary command; the rule reads it the same way and offers the same suggestion. Otherwise the rule
does not depend on `languageOptions`.

## Options

| Option            | Type       | Default                                                 | Effect                                                                                                                                                                                               |
| ----------------- | ---------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onlyWithErrexit` | `boolean`  | `false`                                                 | Report only in files whose prologue enables `errexit`, read exactly as [`require-strict-mode`](./require-strict-mode.md) reads it (the first five top-level statements). The shebang does not count. |
| `builtins`        | `string[]` | `["local", "declare", "typeset", "export", "readonly"]` | Which declaration builtins to check, for example `["local"]` for teams that accept `export X=$(…)` at the top level.                                                                                 |

`onlyWithErrexit` does not apply to two positions: the left side of `&&` or `||`, and the last
command of an `if`, `elif`, `while` or `until` condition. There the script reads the status
explicitly, and it is always the builtin's, so those are reported in every file.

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
export LE_DIR; LE_DIR=$(pwd)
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
values for all five builtins. The rule reports more than shellcheck 0.11.0 in two places: a
substitution inside a parameter expansion operand (`local x="${y:-$(cmd)}"`), which shellcheck does
not look into, and `local -r x=$(cmd)` inside a function, which shellcheck exempts. The rule's
suggestion handles the second by assigning first and then running `readonly`. It also reads the
`builtin` and `command` forms, and honours neither a `# shellcheck disable=SC2155` directive nor
`.shellcheckrc`; use an ESLint disable comment instead.
