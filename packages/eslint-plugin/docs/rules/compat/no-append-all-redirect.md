# `sh/compat/no-append-all-redirect`

Disallow the `&>>` redirection, which appends both stdout and stderr to a file, in scripts whose
target shell lacks it: Bash older than 4.0, including the Bash 3.2 that macOS ships as
`/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | suggestions | `sh/sh`   |

## Rule details

`&>>` arrived in Bash 4.0 (Bash NEWS for 4.0). Bash 3.2 rejects it as a syntax error (``syntax error near unexpected token `>'``), so the whole script fails to run, however rarely the line runs.

The rule reports a redirection whose operator is `&>>`; the report is on the whole redirection. The two-way `&>` (which Bash 3.2 has), `>>`, `2>>`, `>&` and `2>&1` are other operators and are not reported, and neither is any of them in quotes.

The portable spelling is `>> file 2>&1`, which the Bash manual defines `&>>` to mean. The rule offers it as a suggestion: the operator becomes `>>` and ` 2>&1` follows the target word, so the redirection keeps its place among the command's other redirections (`&>> log 2>/dev/null` becomes `>> log 2>&1 2>/dev/null`, which still sends stderr to `/dev/null`).

Under `dialect: "posix"` the parser itself rejects `&>>`, so a POSIX file that uses it fails to parse and this rule does not run on it.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "mksh"` or `"zsh"`: never reports.

### Suggestion

A suggestion rewrites the redirection:

<!-- transform: {"kind": "suggestion", "dialect": "bash", "minBashVersion": "3.2"} -->
```sh
build &>> build.log
# becomes
build >> build.log 2>&1
```

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-append-all-redirect': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 1} -->
```sh
build &>> build.log
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
build >> build.log 2>&1
build &> build.log
echo "use &>> on Bash 4"
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`, `&>>` is fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck 0.11.0 reports nothing for `cmd &>> log` under either `-s sh` or `-s bash`. (`cmd &> log` is different: it reports SC3020 under `-s sh`.) So shellcheck gives no finding for `&>>` in a POSIX sh script or in a script that must support Bash 3.2. This rule exists for both.
