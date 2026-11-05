# `sh/compat/no-nameref`

Disallow namerefs (`declare -n`, `typeset -n`, `local -n`) in scripts that must support a shell lacking
them: Bash older than 4.3, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Namerefs arrived in Bash 4.3 (Bash NEWS for 4.3). Bash 4.2 and older reject `-n` with `local: -n: invalid option`, so the reference is never made, and an assignment through it sets a variable of its own name instead of the caller's.

The rule reads the options of every `declare`, `typeset` and `local` command, up to the first operand, as the builtin does. An option word reports when it is a `-` cluster containing `n` (`-n`, `-rn`); the report is on that word. `export -n`, which removes the export attribute and is in every Bash, is not read, and neither is an `-n` after the first operand or after `--`.

The portable alternative is to pass the variable's name and use it directly. On Bash, assign through the name with `printf -v "$name" '%s' "$value"` and read it with `${!name}`; both are in Bash 3.2. A POSIX target has neither, so its message suggests `eval "$name=\$value"` to assign and `eval "value=\$$name"` to read, after checking that the name is a valid identifier, since `eval` runs whatever the name contains.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.3`.
- `dialect: "posix"`: reports regardless of Bash releases, with the `eval` advice.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-nameref': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
set_result() {
  local -n out=$1
  out=done
}
declare -n alias=target
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
set_result() {
  printf -v "$1" '%s' done
}
read_by_name() {
  printf '%s\n' "${!1}"
}
```

With `minBashVersion: "4.3"` or newer, or with no `minBashVersion`, namerefs are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.3, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

Under `-s sh`, shellcheck 0.11.0 reports the command, not the option: `local -n` draws SC3043 (`local` is undefined in POSIX sh), and `declare -n` and `typeset -n` draw SC3044. Under `-s bash` it reports nothing for a nameref. It does not know which Bash release a script must run on, so it reports nothing for a nameref in a script that must support Bash 4.2 or 3.2. This rule checks that support requirement.
