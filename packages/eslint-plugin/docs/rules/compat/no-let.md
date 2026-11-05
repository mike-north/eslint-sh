# `sh/compat/no-let`

Disallow the `let` builtin in scripts that target POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `posix-portable` | not fixable | `sh/sh`   |

## Rule details

POSIX lists `let` among the command names whose results are unspecified ([Shell Command Language, section 2.9.1.4](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_09_01_04)). dash, the `/bin/sh` of Debian and Ubuntu, has no such command: `let n=1+2` fails with `let: not found` and status 127, and `n` stays unset. Under `set -e` that stops the script.

`bash --posix` and BusyBox ash both accept `let`, so a script can pass on them and still fail on dash.

Under `dialect: "posix"` the parser reads `let` as an ordinary command, and the rule reports a command whose effective name is `let`, after following wrappers such as `command`. It reports the `let` word. `command -v let` only asks about the word and is not reported. A use only a shell with a version variable can reach is not reported either, such as the body of `if [ -n "${BASH_VERSION-}" ]`, because dash never runs it; [version compatibility](../../compat.md#a-branch-for-one-shell) lists the shapes recognized.

A function named `let` anywhere in the file exempts a call that names it directly, since dash can then run that function. This is only a name check across the whole file: it ignores execution order and does not prove the function exists at the call. Each of these stays silent, and the `let` call still fails on dash with `let: not found` and status 127:

- A call that runs before the definition.
- A definition in a branch that is not taken.
- A definition in a subshell, or in a function that is never called.
- A definition removed by a later `unset -f let`.

A call through a wrapper gets no exemption and is reported. `command let n=1` skips the function and fails with status 127, as does `env let n=1`, and dash has no `builtin` at all.

The portable alternative is arithmetic expansion, `n=$((1 + 2))`. The rule offers no suggestion, because `let` sets its exit status from the value of its last expression and an assignment does not, so the rewrite can change what `set -e` or an `if` sees.

This is a POSIX-only gate. Every Bash has `let`, so whether the rule reports depends only on `dialect`, as described in [version compatibility](../../compat.md):

- `dialect: "posix"`: reports regardless of Bash releases.
- `dialect: "bash"` (the default), `"bats"`, `"mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'posix' },
  rules: {
    'sh/compat/no-let': 'error',
  },
}
```

## Examples

### Incorrect

With `dialect: "posix"`:

<!-- example: {"dialect": "posix", "findings": 2} -->
```sh
let n=1+2
let "m = n * 2"
```

### Correct

With `dialect: "posix"`:

<!-- example: {"dialect": "posix"} -->
```sh
n=$((1 + 2))
m=$((n * 2))
```

## When not to use it

Turn the rule off when your scripts only ever run where `let` exists, such as under Bash or BusyBox ash, and set `dialect` to match if you can.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports this construct as SC3039 for a script whose shebang says `sh`. This rule reports it for the dialect you configure, whatever the shebang says, and at the severity you choose.
