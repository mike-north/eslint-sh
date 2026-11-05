# `sh/compat/no-epoch-variables`

Disallow `$EPOCHSECONDS` and `$EPOCHREALTIME` in scripts that must support a shell lacking them: Bash older
than 5.0, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Both variables arrived in Bash 5.0 (Bash NEWS for 5.0). On an older Bash they are simply unset: nothing fails, and the script quietly gets an empty string where it expected a timestamp. Under `set -u` it aborts instead.

The rule reports every parameter expansion of either name (`$EPOCHSECONDS`, `${EPOCHSECONDS:-0}`), unquoted, in double quotes, or in an unquoted here-document, and either name written bare as an operand in arithmetic (`$(( EPOCHSECONDS - start ))`, `(( t = EPOCHREALTIME ))`). Text in single quotes or in a quoted here-document is not an expansion and is not reported, and neither is a longer name such as `$EPOCHSECONDSX`. The report is on the expansion or the bare name.

A read inside a feature-detect that already falls back (`case "${EPOCHREALTIME:-}" in [0-9]*) … ;; *) fallback ;; esac`, or `${EPOCHSECONDS:-$(date +%s)}`) still reports: the rule cannot tell that the fallback makes the read safe, so suppress those lines or use the portable form.

The usual alternative is `$(date +%s)`. It is not POSIX: `%s` is an extension that GNU, BSD and BusyBox `date` all have. It gives whole seconds, so `$EPOCHREALTIME`'s fraction has no portable equivalent; its message says so.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `5.0`.
- `dialect: "posix"`: reports regardless of Bash releases, because POSIX sh does not set either variable.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-epoch-variables': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
start=$EPOCHSECONDS
run_tests
echo "took $(( EPOCHSECONDS - start ))s"
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
start=$(date +%s)
run_tests
echo "took $(( $(date +%s) - start ))s"
echo 'the variable is spelled $EPOCHSECONDS'
```

With `minBashVersion: "5.0"` or newer, or with no `minBashVersion`, both variables are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 5.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck 0.11.0 reports `$EPOCHSECONDS` and `$EPOCHREALTIME` as undefined in POSIX sh (SC3028) under `-s sh`, and nothing under `-s bash`. It does not know which Bash release a script must run on, so it reports nothing for either variable in a script that must support Bash 4.4. This rule checks that support requirement.
