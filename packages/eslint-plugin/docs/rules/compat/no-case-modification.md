# `sh/compat/no-case-modification`

Disallow the case-modifying parameter expansions `${v^}`, `${v^^}`, `${v,}` and `${v,,}` in scripts whose
target shell lacks them: Bash older than 4.0, including the Bash 3.2 that macOS ships as `/bin/bash`.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

The four case-modifying expansions arrived in Bash 4.0 (Bash NEWS for 4.0: "new case-modifying word
expansions"). Bash 3.2 fails the command with `bad substitution` when the word is expanded.

The report is on the whole expansion, with or without a trailing pattern (`${v^^[aeiou]}`). The message shows the `tr` replacement for the operator written: `tr` over the whole value for `^^` and `,,`, and `tr` over the first character (`${v%"${v#?}"}`) followed by the rest (`${v#?}`) for `^` and `,`. A pattern form such as `${w^^a}` changes only the characters the pattern matches, which a plain case-converting `tr` does not reproduce (`banana` becomes `bAnAnA`, not `BANANA`), so for those forms the message offers no `tr` equivalent and tells you to spell out the matching characters.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "posix"`: reports nothing in practice for this syntax, because the POSIX parser rejects it with a parse error before any rule runs.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-case-modification': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 3} -->
```sh
name=${input,,}      # lowercase every character
title=${word^}       # uppercase the first character
flag=${arg^^[a-z]}   # with a pattern
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
name=$(printf '%s' "$input" | tr '[:upper:]' '[:lower:]')
title=$(printf '%s' "${word%"${word#?}"}" | tr '[:lower:]' '[:upper:]')"${word#?}"
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`, the original forms are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave
`minBashVersion` unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports case-modifying expansions in scripts it treats as POSIX sh (SC3059), but it cannot check support for a minimum Bash version, so it cannot report `${v,,}` in a script that must run on Bash 3.2. This rule checks that support requirement.
