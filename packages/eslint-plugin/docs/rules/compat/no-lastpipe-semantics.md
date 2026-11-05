# `sh/compat/no-lastpipe-semantics`

Disallow `shopt -s lastpipe` in scripts that must support a shell lacking the option: Bash older than 4.2,
including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

`lastpipe` arrived in Bash 4.2 (Bash NEWS for 4.2: "a new `lastpipe` shell option"). It runs the last command of a pipeline in the current shell. Bash 3.2 has no such option: `shopt` fails with `invalid shell option name`, and the last command keeps running in a subshell, so a `cmd | while read …; do total=…; done` loop silently loses its assignments.

The rule reports a `shopt` command (also through `builtin` or `command`) whose options, up to the first operand, include `-s` and which names `lastpipe`; the report is on the `lastpipe` word. `shopt -u lastpipe`, a query (`shopt lastpipe`), `shopt -o` (which names `set -o` options) and a name that is not static are not reported.

The portable alternative is process substitution: `while read -r line; do …; done < <(cmd)` keeps the loop in the current shell on every Bash that has process substitution. Process substitution is not POSIX, so for `dialect: "posix"` the message suggests a temporary file (`cmd > "$tmp"`, then `done < "$tmp"`) or a here-document instead. It hides `cmd`'s exit status, though: the pipeline's status was the loop's (or, with `pipefail`, the first failure), and with `< <(cmd)` a failing `cmd` is invisible to the script, so check it another way (for example, write `cmd`'s output to a temporary file and test `cmd`'s status before reading it).

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.2`.
- `dialect: "posix"`: reports regardless of Bash releases.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-lastpipe-semantics': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 1} -->
```sh
shopt -s lastpipe
cmd | while read -r line; do total=$line; done
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
while read -r line; do total=$line; done < <(cmd)
```

With `minBashVersion: "4.2"` or newer, or with no `minBashVersion`, the original forms are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.2, or leave
`minBashVersion` unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck warns that variables assigned in the last pipeline element are lost (SC2030/SC2031), and understands `shopt -s lastpipe` for that purpose, but it cannot check support for a minimum Bash version, so it cannot report the option for a script that must support Bash 3.2. This rule checks that support requirement.
