# `sh/compat/no-source`

Disallow the `source` builtin in scripts that target POSIX sh, where the portable name is `.`.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `posix-portable` | suggestions | `sh/sh`   |

## Rule details

POSIX lists `source` among the command names whose results are unspecified ([Shell Command Language, section 2.9.1.4](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_09_01_04)). dash, the `/bin/sh` of Debian and Ubuntu, has no such command: `source ./lib.sh` fails with `source: not found` and status 127, and the file is never read. Under `set -e` that stops the script.

`bash --posix` and BusyBox ash both accept `source`, so a script can pass on them and still fail on dash.

Under `dialect: "posix"` the parser reads `source` as an ordinary command, and the rule reports a command whose effective name is `source`, after following wrappers such as `command`. It reports the `source` word. `command -v source` only asks about the word and is not reported, and neither is a file that defines its own `source` function, since dash then runs that function. `bash --posix` refuses to define a function with that name, which this rule does not judge. A use only a shell with a version variable can reach is not reported either, such as the body of `if [ -n "${BASH_VERSION-}" ]`, because dash never runs it; [version compatibility](../../compat.md#a-branch-for-one-shell) lists the shapes recognized.

The portable alternative is the `.` special built-in. The rule offers it as a suggestion only where the two read the same file with the same effect, which needs all of these:

- The command is written directly, with no wrapper.
- It has no leading assignment. `FOO=1 . ./lib.sh` leaves `FOO` set afterwards on a POSIX shell, while Bash outside POSIX mode scopes `FOO=1 source ./lib.sh` to that command.
- It has exactly one operand. dash ignores further operands of `.`, where `source` would set the positional parameters.
- The operand has a literal `/`, outside any expansion. With no slash, `.` searches `PATH` and does not look in the current directory.

<!-- transform: {"kind": "suggestion", "dialect": "posix"} -->
```sh
source ./lib.sh
# becomes
. ./lib.sh
```

Other forms get the report without a suggestion.

This is a POSIX-only gate. Every Bash has `source`, so whether the rule reports depends only on `dialect`, as described in [version compatibility](../../compat.md):

- `dialect: "posix"`: reports at any `shellVersion`.
- `dialect: "bash"` (the default), `"bats"`, `"mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the target through `languageOptions`:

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
