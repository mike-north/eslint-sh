# `sh/compat/no-fd-variable`

Disallow `{varname}` redirections, which have the shell pick a free file descriptor and store its
number in a variable (`exec {fd}>file`), in scripts that must support a shell lacking them: Bash older than
4.1, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Descriptor allocation arrived in Bash 4.1 (Bash NEWS for 4.1). Bash 4.0 and older treat `{fd}` as an ordinary word, so `exec {fd}>out` tries to run a command named `{fd}` and fails with `exec: {fd}: not found`.

The rule reports a redirection whose descriptor is written `{name}`, which the parser records separately from the redirection's target; the report is on the whole redirection, including when it closes the descriptor (`exec {fd}>&-`). A numbered descriptor (`3>file`), a `{…}` word separated from the redirection by a space (`echo {fd} >out`), a brace group, and the same text in quotes are not reported.

The portable alternative is a fixed descriptor number: `exec 3>file`, write with `>&3`, then close it with `exec 3>&-`. Pick a number the script does not use for anything else.

Under `dialect: "posix"` the parser itself rejects `{varname}` redirections, so a POSIX file that uses one fails to parse and this rule does not run on it.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.1`.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-fd-variable': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
exec {log}>>"$logfile"
echo started >&"$log"
exec {log}>&-
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
exec 3>>"$logfile"
echo started >&3
exec 3>&-
```

With `minBashVersion: "4.1"` or newer, or with no `minBashVersion`, `{varname}` redirections are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.1, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports `{varname}` redirections only for a script it treats as POSIX `sh` (its SC3xxx portability checks). It does not know which Bash release a script must run on, so it cannot report them for a script that must support Bash 3.2. This rule checks that support requirement.
