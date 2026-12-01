# `sh/compat/no-mapfile`

Disallow the `mapfile` builtin and its synonym `readarray` in scripts that must support a shell lacking
them: Bash older than 4.0, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable     | Languages |
| ------- | ----------- | --------- |
| `bash-3.2`, `posix-portable` | suggestions | `sh/sh`   |

## Rule details

`mapfile` and `readarray` arrived in Bash 4.0. On Bash 3.2 neither is a builtin, so the shell
looks for an external command of that name, fails with `command not found`, and the array is
never filled.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "posix"`: reports regardless of Bash releases.
- `dialect: "mksh"` or `"zsh"`: never reports.

The rule reports every command whose effective command is `mapfile` or `readarray`, after
following transparent wrappers such as `command` and `builtin`. The report is on the whole
command.

### Suggestion

For a direct `mapfile -t [NAME]` or `readarray -t [NAME]` in Bash or Bats, the rule
can suggest a read loop when a single trailing here-string feeds stdin.

<!-- transform: {"kind": "suggestion", "dialect": "bash", "minBashVersion": "3.2"} -->

```sh
mapfile -t lines <<< "$text"
# becomes
{ lines=(); while IFS= read -r || [ -n "$REPLY" ]; do lines+=("$REPLY"); done; } <<< "$text"
```

The loop intentionally leaves `REPLY` set to the empty string. Use the suggestion
when that change is acceptable. With no array name, both forms fill `MAPFILE`.
The destination must be a static array name other than `REPLY`. The suggestion is
also withheld when a `declare`, `typeset`, `local` or `readonly` in the file names
`REPLY` or has an operand that is not static: an integer `REPLY` reads as `0` at end
of input, so the loop would never end, and other attributes change what it stores.

A here-string supplies shell text. Files, pipes, process substitutions, and
inherited stdin can contain NUL bytes, which `read` and `mapfile` handle differently.
Those inputs and leading redirections get a diagnostic without a suggestion.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-mapfile': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 3} -->
```sh
mapfile -t lines < in.txt          # mapfile needs Bash 4.0
git ls-files | readarray -t files  # readarray is the same builtin
command mapfile -t lines < in.txt  # reached through the command wrapper
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
{ lines=(); while IFS= read -r || [ -n "$REPLY" ]; do lines+=("$REPLY"); done; } < in.txt

while IFS= read -r line; do
  printf '%s\n' "$line"
done < in.txt
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`:

<!-- example: {"dialect": "bash", "minBashVersion": "4.0"} -->
```sh
mapfile -t lines < in.txt
```

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports Bash-only features in scripts it treats as POSIX sh (the SC3xxx checks), but
it cannot check support for a minimum Bash version, so it cannot report `mapfile` in a script that must run on
Bash 3.2. shellcheck 0.11.0 does recommend `mapfile` or `read -a` over `a=($(cmd))` splitting (SC2207) under `-s bash`, which is
the opposite advice for a script that must support Bash 3.2. This rule checks that support requirement.
