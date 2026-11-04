# `sh/compat/no-nounset-empty-array`

Disallow whole-array expansions (`"${a[@]}"`, `${a[*]}`) in a script that turns on `set -u`, when
its target shell aborts on an empty array: Bash older than 4.4, including the Bash 3.2 that macOS
ships as `/bin/bash`.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| `bash-3.2`, `posix-portable` | suggestions | `sh/sh`   |

## Rule details

The syntax is in every Bash, but through Bash 4.3, expanding an empty array while `nounset` is on aborts the script with `a[@]: unbound variable`. Bash 4.4 is the first release where it expands to nothing. This is the classic "works on Linux CI, breaks on a Mac" failure: a script that runs under `set -euo pipefail` and passes an optional, possibly empty, argument array dies on macOS `/bin/bash`.

The rule reports when both of these hold:

- the file turns `nounset` on somewhere: a `set` command that enables it (`set -u`, `set -eu`, `set -o nounset`), or a shebang that passes the flag (`#!/bin/bash -eu`, or `#!/usr/bin/env -S bash -eu`). Where in the file that happens is not considered, because a function defined before `set -u` can run after it;
- an expansion is `${name[@]}` or `${name[*]}` with no operator, in quotes or not.

A linter cannot know whether an array is empty when the script runs, so every such expansion reports. The check is file-wide: it ignores `set +u`, so an expansion after the file turned `nounset` back off still reports. It also reports arrays that are visibly non-empty (`a=(x); "${a[@]}"`) and arrays already guarded by a length test (`[[ ${#a[@]} -eq 0 ]] && return`). Its message therefore says "If this array is empty", not that it is. These forms work on an empty array under `set -u` in every Bash, and are not reported: `${#a[@]}`, `${!a[@]}`, `${a[@]-default}`, and the guarded forms below, including an expansion inside `${a[@]+…}` or `${a[@]:+…}` of the same array. The slice `${a[@]:1}` and the replacement `${a[@]/x/y}` were observed to work on Bash 3.2 to 4.1 and fail only on 4.2 and 4.3, which a minimum-version gate cannot express, so they are not reported either.

The rule offers a guarded spelling as a suggestion when the word is exactly the quoted expansion:

- `"${a[@]}"` becomes `${a[@]+"${a[@]}"}`, which gives no words for an empty array and the same words otherwise;
- `"${a[*]}"` becomes `"${a[*]-}"`, which gives the one empty word that `"${a[*]}"` gives for an empty array on Bash 4.4, and the same joined word otherwise.

An unquoted expansion, or one inside a longer word, reports with no suggestion. POSIX sh has no arrays; under `dialect: "posix"` the parser rejects array syntax, so this rule never sees one there.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `shellVersion` unset: never reports. An unset version means the newest Bash.
- `dialect: "bash"` (the default) or `"bats"`: reports when `shellVersion` is older than `4.4`.
- `dialect: "mksh"` or `"zsh"`: never reports.

### Suggestion

A suggestion rewrites the quoted `[@]` form:

<!-- transform: {"kind": "suggestion", "dialect": "bash", "shellVersion": "3.2"} -->
```sh
set -u
run_tool "${extra[@]}"
# becomes
set -u
run_tool ${extra[@]+"${extra[@]}"}
```

## Options

This rule has no options. Set the target through `languageOptions`:

```js
// eslint.config.js
{
  languageOptions: { dialect: 'bash', shellVersion: '3.2' },
  rules: {
    'sh/compat/no-nounset-empty-array': 'error',
  },
}
```

## Examples

### Incorrect

With `shellVersion: "3.2"`:

<!-- example: {"dialect": "bash", "shellVersion": "3.2", "findings": 2} -->
```sh
set -euo pipefail
extra=()
run_tool "${extra[@]}"
echo "args: ${extra[*]}"
```

### Correct

With `shellVersion: "3.2"`:

<!-- example: {"dialect": "bash", "shellVersion": "3.2"} -->
```sh
set -euo pipefail
extra=()
run_tool ${extra[@]+"${extra[@]}"}
echo "args: ${extra[*]-}"
echo "count: ${#extra[@]}"
```

With `shellVersion: "4.4"` or newer, with no `shellVersion`, or in a file that never turns on
`set -u`, whole-array expansions are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.4, or leave `shellVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck 0.11.0 reports nothing for an empty array expanded under `set -u` (`set -u; a=(); echo "${a[@]}"`) under `-s bash`. Under `-s sh` it reports only the array syntax (SC3030, SC3054), not the abort. An empty array under `set -u` is valid Bash from 4.4 on, and shellcheck does not know which Bash release a script must run on. This rule exists for an older target.
