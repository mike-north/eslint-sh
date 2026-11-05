# `sh/compat/no-unicode-escape`

Disallow the `\uXXXX` and `\UXXXXXXXX` escapes in `$'…'` strings in scripts whose target shell does
not decode them to UTF-8: Bash older than 4.2 for most code points, and older than 4.3 for U+0080
to U+00FF. This includes the Bash 3.2 that macOS ships as `/bin/bash`.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Bash 4.2 added `\u` and `\U` escapes to `$'…'` strings (Bash NEWS for 4.2). The release tarballs behave in three ways, observed on real shells (see [Evidence](../../compat.md#evidence)):

- **Bash 4.1 and older** leave the escape as literal text (`$'\u00e9'` is the six characters `\u00e9`), with no error.
- **Bash 4.2** decodes it, but writes a code point from U+0080 to U+00FF as a single Latin-1 byte even in a UTF-8 locale (`e9` for U+00E9, where UTF-8 is `c3 a9`). Every other code point comes out as UTF-8, both `\u2713` and `\U0001F389`.
- **Bash 4.3 and newer** write every code point as UTF-8.

So the minimum version depends on the code point: 4.3 for U+0080 to U+00FF, 4.2 for the rest. A distribution's patched 4.2 may differ from the release tarball.

The rule scans each `$'…'` string as Bash decodes it: `\\` is a backslash, `\cX` is one control character (so in `\cu0041` the `u` belongs to `\c`), and `\u` takes one to four hex digits, `\U` one to eight. A `\u` with no hex digit is literal text. It reports once per string, naming the escape that needs the newest release; the report is on the whole string. Plain `'…'` and `"…"` strings do not decode escapes and are not read, and neither are `printf` formats.

The portable alternative is to write the character's UTF-8 bytes as octal escapes, which every Bash decodes in `$'…'`: `$'\303\251'` for U+00E9. The message gives the bytes for the escape it names.

Under `dialect: "posix"` the parser reads `$'…'` as a literal `$` followed by an ordinary single-quoted string, as dash does, so there is no `$'…'` string for this rule to report.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports an escape when `minBashVersion` is older than its release (4.2, or 4.3 for U+0080 to U+00FF).
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-unicode-escape': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
ok=$'\u2713'
printf '%s\n' $'caf\u00e9'
```

With `minBashVersion: "4.2"`, only the Latin-1 range reports:

<!-- example: {"dialect": "bash", "minBashVersion": "4.2", "findings": 1} -->
```sh
ok=$'\u2713'
printf '%s\n' $'caf\u00e9'
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
ok=$'\342\234\223'
printf '%s\n' $'caf\303\251'
echo '\u00e9 is written literally here'
```

With `minBashVersion: "4.3"` or newer, or with no `minBashVersion`, every escape is fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.3, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports `$'…'` only for a script it treats as POSIX `sh` (its SC3xxx portability checks). It does not know which Bash release a script must run on, so it cannot report a `\u` escape for a script that must support Bash 3.2 or 4.2. This rule checks that support requirement.
