# `sh/compat/no-negative-array-index`

Disallow negative indexed-array subscripts written as a literal (`${arr[-1]}`, `arr[-1]=x`) in scripts
whose target shell lacks them: Bash older than 4.3, including the Bash 3.2 that macOS ships as
`/bin/bash`, and POSIX sh.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | suggestions | `sh/sh`   |

## Rule details

Negative subscripts count back from the end of an indexed array. Bash NEWS for 4.3 introduces assigning, referencing and unsetting elements this way; Bash 4.2 already reads `${arr[-1]}`, but rejects the element length `${#arr[-1]}`, assigning and unsetting with `bad array subscript` (see the [evidence table](../../compat.md#evidence)). The rule uses 4.3, the first release where every use works, so a plain `${arr[-1]}` read at `shellVersion: "4.2"` is reported although 4.2 accepts it. Bash 3.2 fails with `bad array subscript`.

The rule reports a subscript that is a minus sign followed by a nonzero static integer (decimal, octal, hexadecimal, or Bash `base#digits` for bases 2–64), on an expansion (`${arr[-1]}`, `${#arr[-1]}`) or on an assignment (`arr[-1]=x`). It also reports unsetting an element, `unset arr[-1]` (quoted or not, also after options such as `-v` and after `--`), which Bash NEWS for 4.3 covers; that form has no suggestion. It does not evaluate arithmetic expressions or machine-integer overflow. Invalid integer spellings such as `08`, `2#2`, or a leading-zero base prefix (`02#1`, `08#1`) are not evidence of a negative index. It does not report zero in any base (`-0`, `-00`, `-0x0`, `-2#0`, which Bash 3.2 accepts), `${v: -1}` (a substring offset, not a subscript), a computed `-$n`, or a parenthesized `-(1)`. An associative array's `-1` key is a plain string; the rule cannot tell and reports it, but associative arrays need Bash 4.0 anyway.

### Suggestion

For a bare `${NAME[-N]}` read, the rule suggests counting from the length:

<!-- transform: {"kind": "suggestion", "dialect": "bash", "shellVersion": "3.2"} -->

```sh
echo "${arr[-1]}"
# becomes
echo "${arr[$((${#arr[@]}-1))]}"
```

Negative subscripts count back from the highest assigned index plus one, while `${#arr[@]}` counts set elements, so the two agree only for an array without holes. Other forms are reported without a suggestion.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `shellVersion` unset: never reports. An unset version means the newest Bash.
- `dialect: "bash"` (the default) or `"bats"`: reports when `shellVersion` is older than `4.3`.
- `dialect: "posix"`: reports nothing in practice, because POSIX sh has no arrays, because the POSIX parser rejects it with a parse error before any rule runs.
- `dialect: "mksh"` or `"zsh"`: never reports.

## Options

This rule has no options. Set the target through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', shellVersion: '3.2' },
  rules: {
    'sh/compat/no-negative-array-index': 'error',
  },
}
```

## Examples

### Incorrect

With `shellVersion: "3.2"`:

<!-- example: {"dialect": "bash", "shellVersion": "3.2", "findings": 2} -->
```sh
last=${items[-1]}
items[-1]=done
```

### Correct

With `shellVersion: "3.2"`:

<!-- example: {"dialect": "bash", "shellVersion": "3.2"} -->
```sh
last=${items[$((${#items[@]}-1))]}
items[$((${#items[@]}-1))]=done
```

With `shellVersion: "4.3"` or newer, or with no `shellVersion`, the original forms are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.3, or leave
`shellVersion` unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck reports negative array subscripts in scripts it treats as POSIX sh (SC3054), but it cannot target a Bash version, so it cannot report `${arr[-1]}` for a Bash 3.2 target. This rule exists for that target.
