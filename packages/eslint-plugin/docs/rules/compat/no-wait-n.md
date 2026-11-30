# `sh/compat/no-wait-n`

Disallow `wait -n` in scripts that must support a shell lacking it: Bash older than 4.3, including the
Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

`wait -n`, which waits for the next job to finish, arrived in Bash 4.3 (Bash NEWS for 4.3). Bash 4.2 and older reject the option with `wait: -n: invalid option` and return 2 at once. A job pool that throttles itself with `wait -n` therefore stops waiting, and every job runs at the same time, with no error that stops the script.

The rule reads `wait` commands (also through `builtin` or `command`). It reports an option word, up to the first operand or `--`, that is a cluster containing `n` (`-n`, `-fn`); the report is on that word. The rule checks the option cluster and any literal destination for validity before reporting
`-n`. For example, Bash rejects `wait -n!` and `wait -p1 -n`. Bash 5.1 introduced `-p` with a destination variable. Both `-p var` and `-pvar` consume that name as data. When a later expansion can supply more than
one field, the rule keeps a finding on an already recognized `-n`. `-n` of another command (`echo -n`) and an `-n` after an operand are not read.

A script that defines its own `wait` function still reports: the rule reads the name `wait` and does not follow shell function definitions.

The portable alternative is to wait for one job at a time by its PID: keep each job's `$!`, and run `wait "$pid"`, which returns that job's exit status. This waits for the oldest job rather than the first to finish, so a pool that uses it can sit idle behind one slow job, but it never runs more jobs than its limit.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.3`.
- `dialect: "posix"`: reports regardless of Bash releases; POSIX `wait` has no options.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-wait-n': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 1} -->
```sh
for job in a b c d; do
  run "$job" &
  if [ "$(jobs -r | wc -l)" -ge 2 ]; then wait -n; fi
done
wait
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
pids=
for job in a b c d; do
  run "$job" &
  pids="$pids $!"
done
for pid in $pids; do
  wait "$pid" || echo "job $pid failed"
done
```

With `minBashVersion: "4.3"` or newer, or with no `minBashVersion`, `wait -n` is fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.3, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports `wait` options only for a script it treats as POSIX `sh` (its SC3xxx portability checks). It does not know which Bash release a script must run on, so it cannot report `wait -n` for a script that must support Bash 4.2. This rule checks that support requirement.
