# `sh/compat/no-double-bracket`

Disallow `[[ … ]]` in scripts that target POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `posix-portable` | not fixable | `sh/sh`   |

## Rule details

POSIX lists `[[` and `]]` among the words whose results are unspecified ([Shell Command Language, section 2.4](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html#tag_19_04)). dash, the `/bin/sh` of Debian and Ubuntu, looks up a command named `[[` and fails with `[[: not found` and status 127. Under `set -e` a bare test stops the script. In an `if` condition the script carries on down the wrong branch: `if [[ a == a ]]; then echo yes; else echo no; fi` prints `no`.

`bash --posix` and BusyBox ash both accept `[[`, so a script can pass on them and still fail on dash.

Under `dialect: "posix"` the parser reads `[[` as an ordinary command, and the rule reports a command whose effective name is `[[`, after following wrappers such as `command`. It reports the `[[` word, because the parser ends that command at the first `&&` or `||`. `command -v [[` only asks about the word and is not reported. A use only a shell with a version variable can reach is not reported either, such as the body of `if [ -n "${BASH_VERSION-}" ]`, because dash never runs it; [version compatibility](../../compat.md#a-branch-for-one-shell) lists the shapes recognized. A `[[` containing a parenthesis, such as `[[ $a =~ ^(x|y)$ ]]`, is a parse error under `dialect: "posix"` and never reaches this rule.

The portable alternatives are `[ … ]` for tests and `case` for pattern matching. The rule offers no suggestion, because `[` splits and globs its unquoted operands and has no spelling for `==` patterns or `=~`.

This is a POSIX-only gate. Every Bash has `[[`, so whether the rule reports depends only on `dialect`, as described in [version compatibility](../../compat.md):

- `dialect: "posix"`: reports regardless of Bash releases.
- `dialect: "bash"` (the default), `"bats"`, `"mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'posix' },
  rules: {
    'sh/compat/no-double-bracket': 'error',
  },
}
```

## Examples

### Incorrect

With `dialect: "posix"`:

<!-- example: {"dialect": "posix", "findings": 2} -->
```sh
if [[ "$1" == "x" ]]; then echo hi; fi
[[ -n "$a" && -n "$b" ]]
```

### Correct

With `dialect: "posix"`:

<!-- example: {"dialect": "posix"} -->
```sh
if [ "$1" = "x" ]; then echo hi; fi
[ -n "$a" ] && [ -n "$b" ]
case "$1" in
  x*) echo starts-with-x ;;
esac
```

## When not to use it

Turn the rule off when your scripts only ever run where `[[` exists, such as under Bash or BusyBox ash, and set `dialect` to match if you can.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports this construct as SC3010 for a script whose shebang says `sh`. This rule reports it for the dialect you configure, whatever the shebang says, and at the severity you choose. shellcheck keeps the misuse of `[[` and `[`, which this rule does not look at.
