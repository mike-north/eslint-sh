# `sh/compat/no-case-fallthrough`

Disallow the `case` terminators `;&` (run the next branch without testing its pattern) and `;;&`
(go on testing the next patterns) in scripts that must support a shell lacking them: Bash older than 4.0,
including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Both terminators arrived in Bash 4.0 (Bash NEWS for 4.0). Bash 3.2 rejects them as a syntax error (``syntax error near unexpected token `&'``), so the whole script fails to run. POSIX.1-2024 adds `;&`, but dash 0.5.12 still rejects it (`Syntax error: "&" unexpected`), so the rule treats a POSIX target as lacking it until the `sh` binaries people deploy to catch up.

The rule reports a `case` branch whose terminator is `;&` or `;;&`; the report is on the terminator. The usual `;;`, a branch with no terminator, and these characters in quotes or in a pattern are not reported.

There is no mechanical rewrite, so the rule offers no suggestion. The message names the usual restructuring: for `;&`, repeat the next branch's commands at the end of this branch and end it with `;;`; for `;;&`, end this branch with `;;` and test the patterns that follow it in a second `case` statement.

Under `dialect: "posix"` the parser itself rejects both terminators, so a POSIX file that uses them fails to parse and this rule does not run on it.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-case-fallthrough': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
case $level in
  debug) verbose=1 ;&
  info) log=1 ;;
esac
case $file in
  *.tar.gz) compressed=1 ;;&
  *.tar*) archive=1 ;;
esac
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
case $level in
  debug) verbose=1; log=1 ;;
  info) log=1 ;;
esac
case $file in
  *.tar.gz) compressed=1 ;;
esac
case $file in
  *.tar*) archive=1 ;;
esac
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`, both terminators are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

Under `-s sh`, shellcheck 0.11.0 reports `;&` and `;;&` as an error, SC2127 ("To use cases with ;&, specify #!/usr/bin/env bash or ksh", or the `;;&` equivalent naming bash), not as one of its SC3xxx portability checks. It reports the same SC2127 under `-s dash`, reports `;;&` (but not `;&`) under `-s ksh`, and reports nothing under `-s bash`. It does not know which Bash release a script must run on, so it reports nothing for either operator in a script that must support Bash 3.2. This rule checks that support requirement.
