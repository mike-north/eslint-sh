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

For `mapfile -t NAME` or `readarray -t NAME`, written directly (no wrapper and no leading
`VAR=value`) in a Bash or Bats file, the rule suggests a `while IFS= read -r` loop that fills
the same array the same way:

<!-- transform: {"kind": "suggestion", "dialect": "bash", "minBashVersion": "3.2"} -->

```sh
mapfile -t lines < in.txt
# becomes
{ lines=(); while IFS= read -r || [ -n "$REPLY" ]; do lines+=("$REPLY"); done; } < in.txt
```

- `|| [ -n "$REPLY" ]` keeps a last line that has no trailing newline, as `mapfile -t` does.
- Reading with no variable name keeps each line unchanged, including leading and trailing
  spaces and backslashes. The tradeoff is that `read` stores each line in `REPLY`, which
  `mapfile` does not touch. After the loop, `REPLY` is the empty string, whatever it held
  before. `REPLY` is `read`'s own default variable, so this overwrites less than a named loop
  variable such as `line` would. If your script uses `REPLY` across this command, save it
  first or edit the loop.
- The brace group keeps the replacement a single command, so a redirection (`< in.txt`,
  `<<< "$text"`, `< <(cmd)`) or a pipeline (`cmd | mapfile -t lines`) still feeds the loop.
- With no `NAME`, `mapfile` fills `MAPFILE`, and so does the loop.

Other forms are reported without a suggestion, because no loop reproduces them exactly or the
target has no arrays at all: `mapfile` without `-t` (each element keeps its newline), any other
option (`-d`, `-n`, `-O`, `-s`, `-u`, `-C`), an array name that is not static, a leading
assignment, a wrapper, and every file under `dialect: "posix"`.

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
