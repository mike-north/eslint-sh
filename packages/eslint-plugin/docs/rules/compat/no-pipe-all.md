# `sh/compat/no-pipe-all`

Disallow the `|&` pipe, shorthand for `2>&1 |`, in scripts that must support a shell lacking it: Bash older
than 4.0, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | suggestions | `sh/sh`   |

## Rule details

`|&` arrived in Bash 4.0 (Bash NEWS for 4.0). Bash 3.2 rejects it as a syntax error (``syntax error near unexpected token `&'``), so the whole script fails to run.

The rule reports a pipeline whose operator is `|&`; the report is on the operator. A plain `|`, `||`, `&&`, a background `&` followed by a command, a `>&` redirection, and any of these in quotes or comments are other syntax and are not reported.

The portable spelling is `cmd 2>&1 | other`. The Bash manual defines `|&` as an implicit `2>&1` applied after any redirections the left-hand command writes, so writing `2>&1` just before the `|` is exactly equivalent, also after a redirection such as `2>/dev/null`. The rule offers that rewrite as a suggestion. It edits only the operator, so a here-document on the left-hand command keeps its body where it is.

Under `dialect: "posix"` the parser itself rejects `|&`, so a POSIX file that uses it fails to parse and this rule does not run on it.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "mksh"` or `"zsh"`: never reports (in zsh, `|&` is a different operator).

### Suggestion

A suggestion rewrites the operator:

<!-- transform: {"kind": "suggestion", "dialect": "bash", "minBashVersion": "3.2"} -->
```sh
make |& tee build.log
# becomes
make 2>&1 | tee build.log
```

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-pipe-all': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 1} -->
```sh
make |& tee build.log
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
make 2>&1 | tee build.log
make || echo "failed |& retried"
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`, `|&` is fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports `|&` only for a script it treats as POSIX `sh` (its SC3xxx portability checks). It does not know which Bash release a script must run on, so it cannot report `|&` for a script that must support Bash 3.2. This rule checks that support requirement.
