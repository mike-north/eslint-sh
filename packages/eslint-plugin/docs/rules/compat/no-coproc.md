# `sh/compat/no-coproc`

Disallow the `coproc` reserved word in scripts whose target shell lacks it: Bash older than 4.0,
including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

`coproc` arrived in Bash 4.0 (Bash NEWS for 4.0: "a new `coproc` reserved word"). On Bash 3.2 the word is an ordinary command name, so `coproc cat` fails with `command not found` and the `COPROC` array is never set.

The rule reports every `coproc` clause, named or not, on the whole clause. Under `dialect: "posix"` the parser reads `coproc cat` as an ordinary command, and the rule reports a command named `coproc` too.

The portable alternative is a named pipe: create it with `mkfifo`, start the coprocess in the background reading or writing the pipe, and open the pipe from the script.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `shellVersion` unset: never reports. An unset version means the newest Bash.
- `dialect: "bash"` (the default) or `"bats"`: reports when `shellVersion` is older than `4.0`.
- `dialect: "posix"`: reports at any `shellVersion`.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the target through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', shellVersion: '3.2' },
  rules: {
    'sh/compat/no-coproc': 'error',
  },
}
```

## Examples

### Incorrect

With `shellVersion: "3.2"`:

<!-- example: {"dialect": "bash", "shellVersion": "3.2", "findings": 2} -->
```sh
coproc worker { cat; }
coproc sort
```

### Correct

With `shellVersion: "3.2"`:

<!-- example: {"dialect": "bash", "shellVersion": "3.2"} -->
```sh
fifo=$(mktemp -u) && mkfifo "$fifo"
cat < "$fifo" &
exec 3> "$fifo"
printf '%s\n' hello >&3
```

With `shellVersion: "4.0"` or newer, or with no `shellVersion`, the original forms are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave
`shellVersion` unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no check for `coproc` in a script that must run on an older Bash; it cannot target a Bash version. This rule exists for that target.
