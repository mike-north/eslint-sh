---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Upgrade to `sh-ast` 0.13, based on mvdan/sh 3.14.1, and `sh-analysis` 0.3. Function context frames in `getCommandInventory()` now expose a `names` array in declaration order, which is empty for anonymous functions. Update custom rules to read `frame.names` in place of `frame.name`.

`no-dynamic-invocation` now honors `allowInFunctions` when any declared Zsh function name matches. Command inventory uses the updated analysis of tilde expansion, glob patterns, and locale-sensitive escapes.

Match propagated parser errors by `code`. Analysis can throw parser errors from its own installed copy of `sh-ast`, which has separate error constructors.

Recognize escaped literal descriptors in `require-tty-guard`, escaped nonempty array members in `compat/no-nounset-empty-array`, and escaped declaration flags in `no-masked-exit-status` suggestions. `require-tty-guard` requires a known duplication target before treating fd 0 as explicitly redirected.

Built-in rules resolve words using their AST positions. Escaped declaration flags and conditional operands retain their literal meaning, and `require-tty-guard` recognizes a resolved `p` coprocess target in Zsh and mksh. For custom rules, `resolveWord()` keeps its conservative default outside command arguments. To resolve an escaped assignment value like `a\ b` in `label=a\ b`, pass `{ context: 'assignment-value' }` explicitly.

Preserve dependency declarations when any command argument could resolve to a matching name or basename. Withhold edits when unresolved operands could affect the strict-mode prologue, the behavior of a failed directory change, the input to an interactive command, the path used by POSIX `.`, or the variables observed when splitting a declaration.

Use the final known `read -u` descriptor when checking TTY guards, including zero-padded spellings of fd 0. Withhold the wrapper for unresolved descriptors and unsupported duplication targets.

### Diagnostic changes with sh-analysis 0.3

All three examples now report `emptyArray` from `compat/no-nounset-empty-array` with `minBashVersion: '3.2'`.

```bash
set -uf; a=(PATH=~/bin); echo "${a[@]}"
```

```bash
set -u; a=(x); set PATH=a:~/bin; echo "${a[@]}"
```

```bash
set -u; set +u PATH=a:~/bin; a=(); echo "${a[@]}"
```

`sh-analysis` cannot yet prove that the assignment-shaped array member survives when `-f` disables filename generation, or that `PATH=a:~/bin` passed to `set` is one non-option operand. The first script loses its nonempty-array proof. The other two lose the preceding assignment or `+u` proof when analysis reaches the unresolved `set` operand.

The following script also reports `emptyArray` with the Bash 3.2 target. The ANSI-C quoted word supplies one array member in both Bash 3.2 and Bash 5.3, while the escape's text can vary with the shell version and locale. `sh-analysis` cannot yet establish the field count independently of the text.

```bash
set -uf; a=($'\u00e9'); printf '<%s>\n' "${a[@]}"
```

The four examples keep the diagnostic and withhold `guardExpansion` because the proof is blocked by locale or tilde uncertainty.

In Bash mode the following `require-tty-guard` example can now report `unguardedInteractive` without a wrapper suggestion.

```bash
read -p PATH=~ -u 3 answer
```

Bash consumes `PATH=~` as one prompt operand even when the home directory contains spaces, then reads from fd 3. The analyzer cannot establish a single field for the unresolved tilde word, so the rule cannot use the later `-u 3`.

With the same Bash target, `compat/no-test-v` can miss `testV` in the following command because the analyzer cannot yet prove that the first word is a single non-operator operand.

```bash
test PATH=a:~/bin -a -v x
```

With `dialect: 'posix'`, `'zsh'`, or `'mksh'`, the analyzer applies Bash's assignment-argument tilde policy. `no-eval` can report `dynamicSource` for this path, which is literal in dash, default Zsh, and mksh.

```sh
. PATH=a:~/bin
```

For the same reason, `compat/no-printf-time-format` can miss `printfTime` when the analyzer classifies this literal POSIX format as unresolved.

```sh
printf TIME=a:~/'%(%F)T' -1
```

With `dialect: 'zsh'`, `no-eval` can now report `dynamicSource` even though Zsh uses the literal filename `file(.)`.

```zsh
unsetopt GLOB; . ./file(.)
```

With `dialect: 'zsh'`, `no-secret-flags` can now miss `secretFlag` even though Zsh passes the literal value `secret(.)`.

```zsh
unsetopt GLOB; printf '%s\n' --token secret(.)
```

The plugin has no per-command shell option state for these rules. The analyzer treats the parentheses as possible glob syntax even after Zsh disables filename generation.

The same tilde limitation can make `no-secret-flags` miss `secretFlag` in those dialects.

```sh
printf '%s\n' --token TOKEN=a:~/bin
```

Dash, default Zsh, and mksh pass the tilde literally in this argument as well. In Zsh, `setopt MAGIC_EQUAL_SUBST` enables tilde expansion in both the path and the flag value. The analyzer has no dialect or option policy to distinguish these cases. [Zsh option reference](https://zsh.sourceforge.io/Doc/Release/Options.html#index-MAGIC_005fEQUAL_005fSUBST)

In Bash, the following script can now report `dynamicSource`. When Bash starts in `C.UTF-8`, it reads `./é/lib.sh`. Bash parses the line before executing the assignment, so the escape can produce different bytes when the shell starts in `C`. The analyzer treats the path as locale-dependent.

```bash
LC_ALL=C.UTF-8; . ./$'\u00e9'/lib.sh
```

In Bash, the following script can now miss `secretFlag`. When Bash starts in `C.UTF-8`, it passes the literal UTF-8 value `é`. Bash parses the line before executing the assignment, so the escape can produce different bytes when the shell starts in `C`. The analyzer treats the value as locale-dependent.

```bash
LC_ALL=C.UTF-8; printf '%s\n' --token $'\u00e9'
```
