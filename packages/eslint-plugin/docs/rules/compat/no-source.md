# `sh/compat/no-source`

Disallow the `source` builtin in scripts that target POSIX sh, where the portable name is `.`.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `posix-portable` | suggestions | `sh/sh`   |

## Rule details

POSIX lists `source` among the command names whose results are unspecified ([Shell Command Language, section 2.9.1.4](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_09_01_04)). dash, the `/bin/sh` of Debian and Ubuntu, has no such command: `source ./lib.sh` fails with `source: not found` and status 127, and the file is never read. Under `set -e` that stops the script.

`bash --posix` and BusyBox ash both accept `source`, so a script can pass on them and still fail on dash.

Under `dialect: "posix"` the parser reads `source` as an ordinary command, and the rule reports a command whose effective name is `source`, after following wrappers such as `command`. It reports the `source` word. `command -v source` only asks about the word and is not reported. A use only a shell with a version variable can reach is not reported either, such as the body of `if [ -n "${BASH_VERSION-}" ]`, because dash never runs it; [version compatibility](../../compat.md#a-branch-for-one-shell) lists the shapes recognized.

A function named `source` anywhere in the file exempts a call that names it directly, since dash can then run that function. `bash --posix` refuses to define a function with that name, which this rule does not judge. This is only a name check across the whole file: it ignores execution order and does not prove the function exists at the call. Each of these stays silent, and the `source` call still fails on dash with `source: not found` and status 127:

- A call that runs before the definition.
- A definition in a branch that is not taken.
- A definition in a subshell, or in a function that is never called.
- A definition removed by a later `unset -f source`.

A call through a wrapper gets no exemption and is reported. `command source ./lib.sh` skips the function and fails with status 127, as does `env source ./lib.sh`, and dash has no `builtin` at all.

The portable alternative is the `.` special built-in. The rule offers it as a suggestion only where the two read the same file with the same effect, which needs all of these:

- The command is written directly, with no wrapper.
- It has no leading assignment. `FOO=1 . ./lib.sh` leaves `FOO` set afterwards on a POSIX shell, while Bash outside POSIX mode scopes `FOO=1 source ./lib.sh` to that command.
- It has exactly one operand. dash ignores further operands of `.`, where `source` would set the positional parameters.
- The operand is guaranteed to produce one field with a literal `/`. An expansion in `source $DIR/lib.sh` can split the argument into several fields and leave the first one without a slash. With no slash, `.` searches `PATH`.

<!-- transform: {"kind": "suggestion", "dialect": "posix"} -->
```sh
source ./lib.sh
# becomes
. ./lib.sh
```

Other forms get the report without a suggestion.

Those conditions do not cover a file that cannot be read, where the rewrite behaves differently. POSIX says a non-interactive shell aborts when [`.`](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#dot) finds no readable file. `. ./missing || echo fallback` ends the script with status 2 on dash and BusyBox ash and status 1 under `bash --posix`, and the fallback never runs. Bash outside POSIX mode returns status 1 from `source` and runs the fallback, and on dash `source ./missing || echo fallback` also runs it, because `source` is not found. To keep a fallback, test first:

```sh
if [ -r ./lib.sh ]; then . ./lib.sh; else echo fallback; fi
```

This is a POSIX-only gate. Every Bash has `source`, so whether the rule reports depends only on `dialect`, as described in [version compatibility](../../compat.md):

- `dialect: "posix"`: reports regardless of Bash releases.
- `dialect: "bash"` (the default), `"bats"`, `"mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'posix' },
  rules: {
    'sh/compat/no-source': 'error',
  },
}
```

## Examples

### Incorrect

With `dialect: "posix"`:

<!-- example: {"dialect": "posix", "findings": 2} -->
```sh
source ./lib.sh
source "$HOME/.profile"
```

### Correct

With `dialect: "posix"`:

<!-- example: {"dialect": "posix"} -->
```sh
. ./lib.sh
. "$HOME/.profile"
```

## When not to use it

Turn the rule off when your scripts only ever run where `source` exists, such as under Bash or BusyBox ash, and set `dialect` to match if you can.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports this construct as SC3046 for a script whose shebang says `sh`. This rule reports it for the dialect you configure, whatever the shebang says, and at the severity you choose. shellcheck keeps whether it can follow the sourced path (SC1090, SC1091).
