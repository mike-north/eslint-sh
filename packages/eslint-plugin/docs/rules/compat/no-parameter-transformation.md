# `sh/compat/no-parameter-transformation`

Disallow the parameter transformations `${v@op}` in scripts that must support a shell lacking the
operator: `@Q`, `@E`, `@P`, `@A` and `@a` need Bash 4.4, `@U`, `@u`, `@L` and `@K` need Bash 5.1,
and `@k` needs Bash 5.2. POSIX sh has none of them.

| Configs                      | Fixable     | Languages |
| ---------------------------- | ----------- | --------- |
| `bash-3.2`, `posix-portable` | not fixable | `sh/sh`   |

## Rule details

Bash 4.4 added the first transformations (Bash NEWS for 4.4), Bash 5.1 the case operators and `@K`, and Bash 5.2 `@k`. A release that lacks the operator fails with `${v@Q}: bad substitution` at the moment the word is expanded. The boundary of each operator was checked against real shells; see [Evidence](../../compat.md#evidence).

The rule reads every parameter expansion whose operator is `@` followed by one of the ten letters. It reports when the minimum Bash version the file must support predates that letter's release; the report is on the whole expansion. A file that must support Bash 5.0, for example, gets reports for `@U` but not for `@Q`. An `@` inside another expansion's word (`${v:-@Q}`) and text in single quotes are not expansions and are not reported.

The message names an alternative that works on the shells the file must support:

- `@Q`: `printf '%q' "$v"`. It quotes differently (`a\ b` instead of `'a b'`), but `eval` reads it back as the same value. Not offered for a file that must support POSIX sh, whose `printf` has no `%q`.
- `@E`: `printf '%b' "$v"`.
- `@A`: `declare -p v`. It prints the declaration rather than expanding to it, so capture it (`s=$(declare -p v)`) and `eval "$s"` to re-create the variable. Not offered for a file that must support POSIX sh.
- `@U`, `@u`, `@L`: the Bash 4.0 case expansions `"${v^^}"`, `"${v^}"`, `"${v,,}"` when the minimum supported Bash is from 4.0 to 5.0, or a `tr` conversion for an older Bash.
- `@P`, `@a`, `@K`, `@k`: no equivalent expansion; the message says so.

Under `dialect: "posix"` the parser itself rejects `${v@op}`, so a POSIX file that uses it fails to parse and this rule does not run on it.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports an operator when `minBashVersion` is older than its release.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the required support through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
  rules: {
    'sh/compat/no-parameter-transformation': 'error',
  },
}
```

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 3} -->

```sh
log "running ${cmd@Q}"
upper=${name@U}
printf '%s\n' "${args[@]@K}"
```

With `minBashVersion: "5.0"`, only the case operator reports:

<!-- example: {"dialect": "bash", "minBashVersion": "5.0", "findings": 1} -->

```sh
log "running ${cmd@Q}"
upper=${name@U}
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->

```sh
log "running $(printf '%q' "$cmd")"
upper=$(printf '%s' "$name" | tr '[:lower:]' '[:upper:]')
```

With `minBashVersion: "5.2"` or newer, or with no `minBashVersion`, every transformation is fine.

## When not to use it

Turn the rule off when your scripts never run on a Bash older than the operators they use, or
leave `minBashVersion` unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck 0.11.0 reports nothing for `${v@U}`, `${v@Q}` or `${v@a}` under either `-s sh` or `-s bash` (a variable that is never assigned still draws its unrelated SC2154). So shellcheck gives no finding for these expansions in a POSIX sh script or in a script that must support a Bash older than the operator's release. This rule exists for those targets.
