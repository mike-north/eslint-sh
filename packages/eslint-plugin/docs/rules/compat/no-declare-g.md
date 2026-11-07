# `sh/compat/no-declare-g`

Disallow `declare -g` and `typeset -g` in scripts that must support a shell lacking the `-g` option: Bash
older than 4.2, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

`declare -g` arrived in Bash 4.2 (Bash NEWS for 4.2: "declare/typeset has a new `-g` option"). Bash 3.2 rejects it as an invalid option, so the declaration fails and the variable is never created.

The rule reads the options of every `declare` and `typeset` command, up to the first operand, as the builtin does. An option word reports when it is a `-` cluster containing `g` (`-g`, `-gx`, `-Ag`); the report is on that word. `local`, `readonly` and `export` are ignored, and so is a `-g` after the first operand or after `--`.

The portable alternative: in Bash before 4.2 a plain `name=value` inside a function sets the global, as long as the function has not declared the name `local`. The two are not identical: a plain `name=value` assigns to a `local` of the same name declared by a calling function (dynamic scope) instead of creating a global, and it does not carry the attributes `declare -g` can set, such as `-i`, `-A` and `-r`, so a script using those must restructure rather than drop the flag.

The message says so. For a plain `-g` (and `-gx`, which `export name=value` covers) it suggests the assignment. For any other option (`declare -Ag m`, `typeset -gi n=1`, or as separate words `declare -g -A m`, `typeset -g -r c`) it does not suggest `name=value`, which would drop the attribute; it points at declaring the variable outside any function, or raising the target.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.2`.
- `dialect: "posix"`: reports regardless of Bash releases, because POSIX sh has no `declare`.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-declare-g': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
f() {
  declare -g counter=0
  typeset -gx exported=1
}
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
f() {
  counter=0
  export exported=1
}
```

With `minBashVersion: "4.2"` or newer, or with no `minBashVersion`, the original forms are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.2, or leave
`minBashVersion` unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck does not know which Bash a script must run on, so it cannot report `declare -g` for a script that must support Bash 3.2. This rule checks that support requirement.
