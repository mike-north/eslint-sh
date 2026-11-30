# `sh/compat/no-test-v`

Disallow the `-v name` test (`[[ -v x ]]`, `test -v x`, `[ -v x ]`) in scripts whose target shell
lacks it: Bash older than 4.2, including the Bash 3.2 that macOS ships as `/bin/bash`, and POSIX
sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

The `-v` test arrived in Bash 4.2 (Bash NEWS for 4.2). In Bash 4.1 and older, `[[ -v x ]]` is a syntax error (`conditional binary operator expected`), so the whole script fails to parse, not only the test. `test -v x` fails with `unary operator expected`.

The rule reports the `-v` test in two places:

- inside `[[ … ]]`, where the parser gives the test its own node;
- in a `test` or `[` command (also through `builtin` or `command`), where `-v` is an ordinary argument. The rule reads the arguments the way Bash's `test` does: with two arguments a leading `-v` is the operator; with three, the middle one is a binary operator if it can be one, `! -v name` negates the test, and any other three arguments are a syntax error, so `test -v name trailing` is not reported; with four, a leading `!` or surrounding parentheses peel off; anything longer goes through `test`'s own precedence rules, where `-v` is the operator only where a primary is expected and another argument follows it. Bash evaluates such an expression before it rejects arguments left over after it, so a `-v` there is still reported.

A `-v` used as an operand stays clean, as in `[ "$a" = -v ]`, `[ -n -v ]`, or `[[ $a == -v ]]`. A single field can still spell an operator. The rule reports a literal `-v` when its operator role is established across the possible argument spellings. Known text such as the prefix in `PATH=a:~/bin` can rule out operators. The report points to the `[[` test or the `-v` word.

In a straight-line prologue, a plain `set --` establishes that a separate `"$@"` argument
contributes zero fields. The proof ends at a statement that can evaluate code, including an
array subscript, a command substitution, a `printf -v` destination, or an opaque command.
In longer tests, the rule stops at an earlier operand that could make Bash reject the test.
Unresolved fields after a proven unary expression leave that operator's role unchanged.

The portable alternative is `[ -n "${name+set}" ]`. `${name+set}` expands to `set` when the variable is set, even to the empty string, and to nothing when it is unset, and it is safe under `set -u`. Under `dialect: "posix"` the parser does not read `[[` as a test, so only `test` and `[` report there; `[[` itself in a POSIX script is outside this rule.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.2`.
- `dialect: "posix"`: reports `test -v` and `[ -v ]` regardless of Bash releases; dash has no `-v` test.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-test-v': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 3} -->
```sh
if [[ -v CI ]]; then echo ci; fi
if test -v HOME; then echo home; fi
[ ! -v TOKEN ] && exit 1
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
if [ -n "${CI+set}" ]; then echo ci; fi
[ "$flag" = -v ] && verbose=1
grep -v '^#' config
```

With `minBashVersion: "4.2"` or newer, or with no `minBashVersion`, the `-v` test is fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.2, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports `[[` and `test -v` only for a script it treats as POSIX `sh` (its SC3xxx portability checks). It does not know which Bash release a script must run on, so it cannot report `[[ -v x ]]` for a script that must support Bash 3.2. This rule checks that support requirement.
