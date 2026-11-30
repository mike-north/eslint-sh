# `sh/no-unchecked-cd`

Require the failure of `cd`, `pushd` and `popd` to be checked, so a script never carries on in the wrong directory.

| Configs                         | Fixable                      | Languages |
| ------------------------------- | ---------------------------- | --------- |
| `recommended`, `agent-authored` | suggestions (append `\|\| exit`) | `sh/sh`   |

Project wrapper facts are shared through
`settings: { sh: { transparentWrappers: ['with-retry'] } }`. This rule follows
those wrappers and the shared network wrapper; see [shared transparent wrappers](../transparent-wrappers.md).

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
window does not count. Those are the defaults. Both rules read the shared project definition:

```js
{
  settings: { sh: { strictModePrologue: { allowShebangOnly: true, withinStatements: 10 } } },
  rules: { 'sh/no-unchecked-cd': 'error' },
}
```

With this definition, `#!/bin/bash -e` counts and a `set -e` at statement six counts for both
rules. The defaults are `allowShebangOnly: false` (shebang flags are bypassed by
`bash script.sh`) and `withinStatements: 5`. Invalid explicit values throw a named shared-setting
configuration error; the fields are not per-rule options. See
[the shared prologue definition](./require-strict-mode.md#shared-prologue-definition).
Set `ignoreWhenErrexit` to `false` to report anyway.

**Files run by bats.** With `languageOptions.dialect` set to `"bats"`, a bare `cd` (or `pushd` or
`popd`) written directly in the body of a `@test` block, or of a top-level `setup`, `teardown`,
`setup_file` or `teardown_file` function, is not reported: bats runs those bodies with `errexit`
on, so a failed `cd` fails the test. The same holds for a `cd` directly in a `( … )` subshell that
is itself a statement of such a body (`( cd "$dir"; make )`), because the subshell inherits
`errexit` and its failing status fails the test. A `$( … )` command substitution does not count: it
is reported as before.

The rule reads the body in order. After a plain `set +e` (or `set +o errexit`) in the same body,
`errexit` is off, and a later `cd` is reported again, because the test carries on after the failed
`cd`. A later plain `set -e` turns it back on, so `set +e; set -e; cd x` is not reported while
`set +e; set -e; set +e; cd x` is. A `cd` written before the `set +e` is still covered.

What the rule cannot tell: a `set +e` (or `shopt`, `eval 'set +e'`, `set "$flags"`) that is nested
in an `if`, loop or function, that lives in a file the test `load`s or `source`s or in a helper it
calls, or that ran in `setup` before the test starts. It reads each body on its own, assuming
`errexit` starts on, so none of these are seen, and a `cd` after one of them is not reported.
For example, bats runs `setup` in the same shell as the test, so after
`setup() { set +e; }` a bare `cd` in a `@test` has no `errexit` either, yet it is not reported.
Likewise a `cd` nested in an `if`, loop or `case` inside the body, a negated `! cd x`, a `cd` in
any other function of the same file, and a `cd` in a file read under another dialect (a `.sh` file)
are reported as usual. `run cd x` is not reported either, as before: `run` is not one of the
wrappers this rule follows, so the command it sees is `run`.

**Suggestion.** The editor suggestion appends ` || exit` after the command and its redirections. When the rule accounts for `errexit` and a tracked `set` has an unresolved option, the rule withholds the suggestion because `errexit` may already handle failure. The rule also withholds the suggestion when a literal or computed command name could invoke
`trap` with an `ERR` or `ZERR` operand, and in Zsh when the file defines a `TRAPZERR` function
(or assigns the `functions` parameter). Adding `|| exit` can suppress an error trap.

<!-- transform: {"kind": "suggestion"} -->

```sh
cd "$build" > /dev/null
# becomes
cd "$build" > /dev/null || exit
```

It is not offered where appending would change the meaning: when the `cd` is already part of an
`&&`/`||` list or a pipeline, negated, in the background, or followed by a here-document.

The rule reads `languageOptions.dialect` only for the bats exemption above; no other option affects it.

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
shellcheck. The checks differ when errexit comes from a shebang such as `#!/bin/bash -e`:
shellcheck treats it as `set -e` and suppresses SC2164, while `ignoreWhenErrexit` reads only
`set` statements in the prologue, so this rule still reports an unchecked `cd`.
