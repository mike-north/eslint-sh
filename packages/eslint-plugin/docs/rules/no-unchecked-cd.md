# `sh/no-unchecked-cd`

Require the failure of `cd`, `pushd` and `popd` to be checked, so a script never carries on in the wrong directory.

| Configs                         | Fixable                      | Languages |
| ------------------------------- | ---------------------------- | --------- |
| `recommended`, `agent-authored` | suggestions (append `\|\| exit`) | `sh/sh`   |

## Rule details

When `cd` fails, the script keeps running in the directory it was already in, and every relative
path after it silently means something else. `cd "$build"; rm -rf *` is the classic disaster.
`pushd` and `popd` change the directory (and the directory stack) and fail the same way.

A directory-changing command is **checked** when its exit status decides what runs next:

- it is the left side of `&&` or `||` (`cd x || exit`, `cd x || return`, `cd x && make`);
- it is the last command of an `if`, `elif`, `while` or `until` condition;
- it is the right side of a list, or the last command of a `{ …; }` group or `( … )` subshell,
  whose own status is checked in one of these ways (`a && cd x || exit`, `{ cd x; } || exit`).

Everything else reports: a bare `cd`, `cd` in a function, loop or `case` body, a pipeline stage, a
background job, and `cd` inside a subshell (`( cd x; make )`). The subshell keeps the script's own
directory intact, but the commands after a failed `cd` inside it still run in the wrong place, so
it must be checked there too. A negated `! cd x` is only as checked as the position it sits in.

The command is recognized after transparent wrappers, so `builtin cd x` and `command cd x` are
read as `cd`.

**Files running under `set -e`.** A file whose prologue enables `errexit` stops at a failed `cd`
by itself, so the rule is quiet there. "Prologue" is read exactly as
[`require-strict-mode`](./require-strict-mode.md) reads it: the first five top-level statements,
tracked in order, so a later `set +e` undoes an earlier `set -e`, and a `set -e` outside that
window does not count. Set `ignoreWhenErrexit` to `false` to report anyway.

**Suggestion.** The editor suggestion appends ` || exit` after the command and its redirections.

<!-- transform: {"kind": "suggestion"} -->

```sh
cd "$build" > /dev/null
# becomes
cd "$build" > /dev/null || exit
```

It is not offered where appending would change the meaning: when the `cd` is already part of an
`&&`/`||` list or a pipeline, negated, in the background, or followed by a here-document.

The rule does not depend on `languageOptions`.

## Options

| Option              | Type      | Default | Effect                                                                      |
| ------------------- | --------- | ------- | --------------------------------------------------------------------------- |
| `ignoreWhenErrexit` | `boolean` | `true`  | Skip files whose prologue enables `errexit` (for example `set -euo pipefail`). |

```js
// eslint.config.js
{
  rules: {
    'sh/no-unchecked-cd': ['error', { ignoreWhenErrexit: false }],
  },
}
```

## Examples

### Incorrect

<!-- example: {"findings": 5} -->
```sh
cd "$build"                 # a failure goes unnoticed
rm -rf ./*                  # ...and this runs in the wrong directory

pushd /tmp                  # pushd and popd fail the same way
popd

( cd "$dir"; make )         # inside a subshell, still unchecked

f() {
  cd "$1"                   # a function body does not check it
}
```

### Correct

```sh
cd "$build" || exit 1
cd "$build" || return
cd "$build" && make

if cd "$build"; then make; fi
while ! cd "$build"; do sleep 1; done

( cd "$dir" || exit; make )
```

With `errexit` in the prologue (the first five top-level statements), a bare `cd` is fine:

```sh
set -euo pipefail
cd "$build"
```

## When not to use it

Turn the rule off when every script already starts with `set -e` and you would rather not think
about the distinction (the default `ignoreWhenErrexit` already covers that), or when a project
deliberately tolerates a failed `cd`, such as `cd "$dir" 2>/dev/null; true`. Prefer writing the
`|| true` so the intent is explicit.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck overlaps with SC2164 ("Use `cd ... || exit` in case `cd` fails"), and this rule
enforces the same practice. It exists anyway because it offers a suggestion, covers `pushd` and
`popd`, can be turned off per file by `set -e` detection that follows the same prologue reading as
`require-strict-mode`, and is part of the shipped presets, so the policy applies without running
shellcheck. If you already run shellcheck with SC2164 enabled, the two agree on the common cases.
