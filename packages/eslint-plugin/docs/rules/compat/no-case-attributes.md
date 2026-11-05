# `sh/compat/no-case-attributes`

Disallow the case-converting attributes `declare -l` and `declare -u` (also through `typeset` and
`local`) in scripts that must support a shell lacking them: Bash older than 4.0, including the Bash 3.2
that macOS ships as `/bin/bash`, and POSIX sh.

| Configs                      | Fixable     | Languages |
| ---------------------------- | ----------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

The `-l` and `-u` attributes arrived in Bash 4.0 (Bash NEWS for 4.0), with the case-modifying expansions that [`sh/compat/no-case-modification`](./no-case-modification.md) reports. Bash 3.2 rejects the option with `declare: -l: invalid option`, so the declaration fails and the variable is left unset.

The rule reads the options of every `declare`, `typeset` and `local` command, up to the first operand, as the builtin does. An option word reports when it is a `-` cluster containing `l` or `u` (`-l`, `-u`, `-lx`); the report is on that word. A cluster with both (`-lu`) gets its own message: where the attributes exist, the two cancel out and leave the value as written (observed on Bash 4.0 and 5.3), so the fix is to drop both letters. `-u` of another command (`read -u 3`) and an option after the first operand or after `--` are not read.

The portable alternative is to convert the value when it is assigned, with `tr`: `v=$(printf '%s' "$v" | tr '[:upper:]' '[:lower:]')` for `-l`, and `tr '[:lower:]' '[:upper:]'` for `-u`. An attribute converts every later assignment too, so convert at each assignment that needs it.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "posix"`: reports regardless of Bash releases, because POSIX sh has no `declare`.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-case-attributes': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->

```sh
declare -l answer=$1
f() {
  local -u code=$2
}
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->

```sh
answer=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')
f() {
  local code
  code=$(printf '%s' "$2" | tr '[:lower:]' '[:upper:]')
}
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`, the attributes are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

Under `-s sh`, shellcheck 0.11.0 reports the command, not the option: `declare -l` and `declare -u` draw SC3044 (`declare` is undefined in POSIX sh), and `local -l` and `local -u` draw SC3043. Under `-s bash` it reports nothing for these options. It does not know which Bash release a script must run on, so it reports nothing for `declare -l` in a script that must support Bash 3.2. This rule checks that support requirement.
