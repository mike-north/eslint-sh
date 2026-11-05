# `sh/compat/no-associative-arrays`

Disallow associative arrays (`declare -A`, `typeset -A`) in scripts that must support a shell lacking
them: Bash older than 4.0, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable     | Languages |
| ------- | ----------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Associative arrays arrived in Bash 4.0. Bash 3.2 rejects `declare -A` as an invalid option, so
the script fails where the array is declared. Worse, if the script keeps going, every later
`${map[key]}` silently indexes an ordinary array by the arithmetic value of `key`, so lookups
return the wrong values without an error.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "posix"`: reports regardless of Bash releases, because POSIX sh has no arrays.
- `dialect: "mksh"` or `"zsh"`: never reports.

The rule reads the options of every `declare` and `typeset` command, up to the first operand,
as the builtin itself does. Option processing stops at a variable name, at `--`, and at a word
that is not static. An option word reports when it is a `-` cluster containing `A`, such as
`-A`, `-gA`, or `-Ar`. The report is on that option word. Commands written through `builtin`
or `command` are recognized too, and so is `declare` under `dialect: "posix"`, where it parses
as an ordinary command.

The rule deliberately ignores:

- `local -A`, `readonly -A`, and `export -A`;
- `declare -a` (indexed arrays exist in every Bash) and `declare +A`;
- an `-A` after the first operand (`declare m -A`) or after `--`.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-associative-arrays': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 4} -->
```sh
declare -A ports            # associative arrays need Bash 4.0
typeset -A ports            # the same declaration through typeset
declare -gA ports=([web]=80) # `A` inside an option cluster
builtin declare -A ports    # reached through the builtin wrapper
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
# Keep the mapping as JSON and look keys up with jq.
port=$(jq -r --arg k "$service" '.[$k]' ports.json)

declare -a hosts            # indexed arrays exist in Bash 3.2
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`:

<!-- example: {"dialect": "bash", "minBashVersion": "4.0"} -->
```sh
declare -A ports
```

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck 0.11.0 reports the command, not the option: under `-s sh`, `declare -A` draws SC3044 (`declare` is undefined in POSIX sh), and `local -A` draws SC3043. Under `-s bash` it reports nothing. It has no way to check support for a minimum Bash version, so it reports nothing for `declare -A` in a script that must run on Bash 3.2. This rule checks that support requirement.
