# `sh/compat/no-globstar`

Disallow `shopt -s globstar` in scripts that must support a shell lacking the option: Bash older than 4.0,
including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

The `globstar` option, which makes `**` match across directories, arrived in Bash 4.0 (Bash NEWS for 4.0). Bash 3.2 has no such option: `shopt` prints `globstar: invalid shell option name`, the script carries on, and `**` then matches like `*`. A recursive glob therefore matches fewer files, often none, with no failure.

The rule reads `shopt` commands (also through `builtin` or `command`) whose options, up to the first operand, include `-s`, and reports a `globstar` operand; the report is on that word. `shopt -u globstar` turns the option off, a `-u` or `-o` beside the `-s` changes what the command does, a query (`shopt globstar`, `shopt -q globstar`) turns nothing on, and an operand that is not a static word cannot be read, so none of those reports.

The portable alternative is `find`, for example `find dir -name '*.txt'`.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.0`.
- `dialect: "posix"`: reports regardless of Bash releases, because POSIX sh has no `shopt`.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-globstar': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 1} -->
```sh
shopt -s nullglob globstar
for f in src/**/*.sh; do lint "$f"; done
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
find src -name '*.sh' -exec lint {} \;
shopt -s nullglob
```

With `minBashVersion: "4.0"` or newer, or with no `minBashVersion`, `globstar` is fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.0, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports `shopt` only for a script it treats as POSIX `sh` (its SC3xxx portability checks). It does not know which Bash release a script must run on, so it cannot report `globstar` for a script that must support Bash 3.2. This rule checks that support requirement.
