# `sh/compat/no-printf-time-format`

Disallow `printf`'s `%(fmt)T` date format in scripts that must support a shell lacking it: Bash older than
4.2, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

The `%(fmt)T` directive arrived in Bash 4.2 (Bash NEWS for 4.2). Bash 4.1 rejects it with ``printf: `(': invalid format character``, so the timestamp is never printed.

The rule reads `printf` commands (also through `builtin` or `command`). The format is the first argument after an optional `-v name` and `--`; when it is a static word, the rule scans it as `printf` does: `%%` is a literal percent sign, and a directive may carry flags, a width and a precision before the `(`. A format with a `%(…)T` directive reports, on the format word. A format that is not static (`printf "$fmt"`) cannot be read, and the same text as another argument or in another command (`echo '%(%Y)T'`) is not a format, so neither reports.

The portable alternative for the current time is `date '+fmt'`, which takes the same `strftime` format. `printf '%(fmt)T' N` formats an arbitrary epoch time `N`, which has no portable `date` spelling (GNU `date -d @N` and BSD `date -r N` differ), so convert those by hand.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.2`.
- `dialect: "posix"`: reports regardless of Bash releases; dash's `printf` has no `%(fmt)T`.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-printf-time-format': 'error',
  },
}
```

## Diagnostic changes with sh-analysis 0.3

The rule can now miss `printfTime` for this format with `dialect: "posix"`.

```sh
printf TIME=a:~/'%(%F)T' -1
```

POSIX shells such as dash leave the tilde in this argument literal. The analyzer cannot yet select a POSIX tilde policy, so it applies Bash's assignment-argument expansion rules and treats the format as unresolved. The rule skips that format.

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
printf '%(%Y-%m-%d)T\n' -1
printf -v stamp '[%(%H:%M:%S)T]' -1
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
date '+%Y-%m-%d'
stamp="[$(date '+%H:%M:%S')]"
printf '100%%(of it)T\n'
```

With `minBashVersion: "4.2"` or newer, or with no `minBashVersion`, `%(fmt)T` is fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.2, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck 0.11.0 reports nothing for `printf "%(%s)T\n" -1` under either `-s sh` or `-s bash`. So shellcheck gives no finding for `%(fmt)T` in a POSIX sh script or in a script that must support Bash 3.2. This rule exists for both.
