# `sh/compat/no-nounset-empty-array`

Disallow whole-array expansions (`"${a[@]}"`, `${a[*]}`) in a script that turns on `set -u`, when
its target shell aborts on an empty array: Bash older than 4.4, including the Bash 3.2 that macOS
ships as `/bin/bash`.

| Configs | Fixable | Languages |
| ------- | ------- | --------- |
| None (opt-in) | suggestions | `sh/sh`   |

## Rule details

The syntax is in every Bash, but through Bash 4.3, expanding an empty array while `nounset` is on aborts the script with `a[@]: unbound variable`. Bash 4.4 is the first release where it expands to nothing. This is the classic "works on Linux CI, breaks on a Mac" failure: a script that runs under `set -euo pipefail` and passes an optional, possibly empty, argument array dies on macOS `/bin/bash`.

The rule considers an expansion when both of these hold:

- the file turns `nounset` on somewhere: a `set` command that enables it (`set -u`, `set -eu`, `set -o nounset`), or a shebang that passes the flag (`#!/bin/bash -eu`, or `#!/usr/bin/env -S bash -eu`). This is the conservative starting point because a function defined before `set -u` can run after it;
- an expansion is `${name[@]}` or `${name[*]}` with no operator, in quotes or not.

The rule suppresses a report only when a narrow local proof establishes safety:

- a preceding static `set +u` or `set +o nounset` leaves nounset off;
- an ordinary assignment such as `a=(x)` or `a=("")` guarantees a member. `FUNCNAME` is excluded because it does not obey ordinary assignment semantics. Every element must be a static word; quoted empty strings count, while computed words and unquoted globs do not;
- `[ "${#a[@]}" -eq 0 ] && return` exits the current function on the empty path, or the same zero-length check uses `exit`. `test` and `[[ ... ]]` spellings are also recognized. With `[` or `test`, the length operand must be an ordinary double-quoted word: unquoted counts can split under a changed `IFS`, making the test fail without proving the array non-empty. An optional literal numeric return/exit status is allowed;
- the expansion is in the then arm of a single positive length test: `[ "${#a[@]}" -gt 0 ]`, `[[ ${#a[@]} -ne 0 ]]`, or `(( ${#a[@]} ))`, for example.

Facts stay in one sequential statement list. A simple assignment invalidates the fact for its target, so `a=(x); a=()` still reports. Static `set` commands apply option changes in order, so re-enabling nounset removes the off proof. Other calls, including function calls, `unset`, and `shopt`, and compound statements discard facts. Assignments and option changes in a function, loop, branch, or subshell do not establish facts in the surrounding list. A loop's word list can use facts from immediately before the loop; its body starts afresh. Redirections, background statements, prefix assignments on the expanding command, arithmetic expansions, indirect expansions, localized strings, or other potentially mutating argument expansions prevent a proof.

A top-level `return` is not an exit proof: when the script is executed rather than sourced, Bash rejects it and continues to the expansion. For example, `set -u; a=(); [ "${#a[@]}" -eq 0 ] && return; echo "${a[@]}"` still reports. Put that guard inside a function or use `exit` when the intended behavior is to exit the script.

The rule does not interpret function bodies at call sites, follow sourced files, or prove data returned by other commands. Dynamic command names, actual calls to `eval`, `source`, `.`, `trap`, `alias`, `unalias`, `enable`, `fc`, `read`, `mapfile`, `readarray`, `getopts`, `unset`, or `let`, indirect expansions (including key/name forms), localized strings, writes or `for`/`select` bindings to special `BASH_*` variables, the executable `PS4` trace prefix, or writable intrinsic integers (`OPTIND`, `RANDOM`, `SECONDS`), definitions overriding proof builtins, function names outside plain shell identifiers, and unrecognized wrapper flags disable local proofs for the file, including when reached through `builtin` or `command` wrappers. Wrapped declaration commands, and declarations using readonly, integer, associative-array or reference attributes or unmodeled arguments, disable local proofs for the file. A reference or integer variable can write interpreter arrays indirectly, so a later `set +u` is not trusted either. Ordinary `local a` and `local -a a` declarations do not block a subsequent literal assignment proof. Unmodeled arithmetic (including numeric `[[ ... ]]` operands, array indices, slices and `let`), `[[ -v ... ]]`, and coprocesses also disable local proofs because they can evaluate variable text or change special arrays. Direct array lengths and literal nonnegative integers remain supported in arithmetic tests. A `printf` call is considered inert only with a static format made of literal text, `%%`, and the simple string conversions `%s`, `%b`, `%q`, or `%c`; `-v` requires a plain ordinary variable name. Other formats, interpreter-backed or unknown destinations and `%n` can write interpreter state, so they disable local proofs, including through wrappers. Command-based `[` and `test` forms require fixed non-name-lookup operators and operands known to be one word (static or a single double-quoted scalar word). `-v`/`-R`, unknown operators, multiword expansions and unmodeled compound tests disable local proofs: their argument parsing can reach arithmetic variable-name evaluation. These restrictions avoid trusting an assignment that can fail, write through a reference, or run under changed interpreter behavior. Ordinary builtin behavior and ordinary variables are assumed when the file contains no evidence to the contrary; this is not a model of arbitrary startup or sourced-caller state.

Consequently, guarded code can still report where the proof would require another execution path, an intervening call, a caller contract, or one of the excluded constructs. The message says the expansion is not proven safe and remains conditional on the array actually being empty and nounset being on.

These forms work on an empty array under `set -u` in every Bash, and are not reported: `${#a[@]}`, `${!a[@]}`, `${a[@]-default}`, and the guarded forms below, including an expansion inside `${a[@]+…}` or `${a[@]:+…}` of the same array. The slice `${a[@]:1}` and the replacement `${a[@]/x/y}` were observed to work on Bash 3.2 to 4.1 and fail only on 4.2 and 4.3, which a minimum-version gate cannot express, so they are not reported either.

The rule offers a guarded spelling as a suggestion when the word is exactly the quoted expansion:

- `"${a[@]}"` becomes `${a[@]+"${a[@]}"}`, which gives no words for an empty array and the same words otherwise;
- `"${a[*]}"` becomes `"${a[*]-}"`, which gives the one empty word that `"${a[*]}"` gives for an empty array on Bash 4.4, and the same joined word otherwise.

An unquoted expansion, one inside a longer word, or an expansion whose local proof is blocked solely by locale or tilde uncertainty reports with no suggestion. POSIX sh has no arrays; under `dialect: "posix"` the parser rejects array syntax, so this rule never sees one there.

This is a version-compat rule. Whether it reports depends only on `languageOptions`, as
described in [version compatibility](../../compat.md):

- `minBashVersion` unset: no Bash version constraint, so no report under `bash` or `bats`.
- `dialect: "bash"` (the default) or `"bats"`: reports when `minBashVersion` is older than `4.4`.
- `dialect: "mksh"` or `"zsh"`: never reports.

### Suggestion

A suggestion rewrites the quoted `[@]` form:

<!-- transform: {"kind": "suggestion", "dialect": "bash", "minBashVersion": "3.2"} -->
```sh
set -u
run_tool "${extra[@]}"
# becomes
set -u
run_tool ${extra[@]+"${extra[@]}"}
```

## Options

This rule has no options. It is an explicit opt-in for `bash-3.2`. Enable it when a script
runs with `set -u` on Bash below 4.4 and its arrays can really be empty. Its local proofs
cannot establish every caller or helper contract, so scripts whose arrays are always non-empty
can still produce noise. `posix-portable` continues to enable it.

Extend the preset and enable the rule explicitly:

```js
// eslint.config.js
import { defineConfig } from 'eslint/config';
import sh from '@eslint-sh/eslint-plugin';

export default defineConfig({
  files: ['**/*.sh'],
  extends: [sh.configs['bash-3.2']],
  rules: {
    'sh/compat/no-nounset-empty-array': 'error',
  },
});
```

For another target, set `languageOptions.minBashVersion` explicitly. The rule reports only below
Bash 4.4; enabling it does not change that boundary.

## Diagnostic changes with sh-analysis 0.3

The following script now reports `emptyArray` with `minBashVersion: "3.2"` even though `-f` disables filename generation.

```bash
set -uf; a=(PATH=~/bin); echo "${a[@]}"
```

Bash 3.2 expands the tilde and retains one member with filename generation disabled. Bash 5.3 retains the literal member. The analyzer cannot yet express that at least one field survives when the member's text is unresolved.

Both `set` examples below now report `emptyArray` with the same target.

```bash
set -u; a=(x); set PATH=a:~/bin; echo "${a[@]}"
```

```bash
set -u; set +u PATH=a:~/bin; a=(); echo "${a[@]}"
```

The analyzer cannot yet identify `PATH=a:~/bin` as a single-field non-option operand to `set`. The first script loses the proof from `a=(x)`. The second loses the proof that `+u` disabled nounset.

The following script also reports `emptyArray` with the Bash 3.2 target. The ANSI-C quoted word supplies one array member in both Bash 3.2 and Bash 5.3, while the escape's text can vary with the shell version and locale. `sh-analysis` cannot yet establish the field count independently of the text.

```bash
set -uf; a=($'\u00e9'); printf '<%s>\n' "${a[@]}"
```

The four examples keep the diagnostic and withhold `guardExpansion` because the proof is blocked by locale or tilde uncertainty.

## Examples

### Incorrect

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2", "findings": 2} -->
```sh
set -euo pipefail
extra=()
run_tool "${extra[@]}"
echo "args: ${extra[*]}"
```

### Correct

With `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
set -euo pipefail
extra=()
run_tool ${extra[@]+"${extra[@]}"}
echo "args: ${extra[*]-}"
echo "count: ${#extra[@]}"
```

Local proofs also allow these forms with `minBashVersion: "3.2"`:

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
set -u
extra=(--verbose)
run_tool "${extra[@]}"
```

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
set -u
set +u
extra=()
run_tool "${extra[@]}"
```

<!-- example: {"dialect": "bash", "minBashVersion": "3.2"} -->
```sh
run_optional() {
  set -u
  extra=()
  [ "${#extra[@]}" -eq 0 ] && return
  run_tool "${extra[@]}"
}
run_optional
```

With `minBashVersion: "4.4"` or newer, with no `minBashVersion`, or in a file that never turns on
`set -u`, whole-array expansions are fine.

## When not to use it

Turn the rule off when your scripts never run on Bash older than 4.4, or leave `minBashVersion`
unset, which makes the rule report nothing.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck 0.11.0 reports nothing for an empty array expanded under `set -u` (`set -u; a=(); echo "${a[@]}"`) under `-s bash`. Under `-s sh` it reports only the array syntax (SC3030, SC3054), not the abort. An empty array under `set -u` is valid Bash from 4.4 on, and shellcheck does not know which Bash release a script must run on. This rule exists for an older target.
