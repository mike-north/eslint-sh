---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Upgrade to `sh-ast` 0.13, based on mvdan/sh 3.14.1, and use the dialect-aware word facts from `sh-analysis` 0.4. Function context frames in `getCommandInventory()` now expose a `names` array in declaration order, which is empty for anonymous functions. Update custom rules to read `frame.names` in place of `frame.name`. Command sites expose a frozen `argvFacts` array alongside `argv`, with the same original word indices.

Built-in rules use the parsed dialect and the word's AST position. Bats uses Bash expansion rules. Custom `resolveWord()` calls use the source dialect and retain their conservative context default outside command arguments. Pass `{ context: 'assignment-value' }` to resolve an escaped assignment value like `a\ b` in `label=a\ b`. When handling propagated parser errors, match their `code`; the constructor belongs to the parser instance used by the operation.

- `no-dynamic-invocation` matches any declared Zsh dispatcher name after quote removal, so `allowInFunctions: ['two']` covers `function one tw\o { "$@"; }`.
- `require-tty-guard` reads descriptor and option syntax by dialect. A Bash prompt that supplies one field leaves the later descriptor visible. mksh coprocess input is recognized, and the wrapper suggestion is withheld when it could hide an invalid descriptor or option or change an observed exit status.
- `compat/no-nounset-empty-array` uses field bounds to prove a surviving array member and recognizes inert single-field tests. The strict-mode, directory-change and masked-exit-status rules require proof that `set` ran before crediting an enabled option.
- `compat/no-test-v` retains a proven operator across unresolved trailing fields and accounts for empty `"$@"` after a plain `set --` only across operations that cannot evaluate shell code. The wait and printf compatibility rules distinguish valid options and destination operands from rejected ones.
- Dependency declarations and wrapper rules use a known basename when the directory is unresolved. An unresolved word with no basename can still make dependency usage incomplete.
- `no-eval` and `no-secret-flags` honor the literal assignment-shaped tilde spelling in dash and default Zsh. The declaration-split suggestion still requires enough information to rule out changes to variable lookup.

Strict-mode insertion is an editor suggestion. It changes shell options and can stop scripts that currently continue after an error or an unset expansion. The negative-index rule reports without offering a length-based rewrite, since array density is unproven. The POSIX source rule gives manual advice because lint cannot prove that the file will be readable. The mapfile read-loop suggestion requires a trailing here-string and intentionally changes `REPLY`.

### Remaining analysis limits

The rules assume the analyzer's default shell options. For example, Zsh's literal `file(.)` and `secret(.)` after `unsetopt GLOB` can still produce a `dynamicSource` report or suppress a `secretFlag` report. `MAGIC_EQUAL_SUBST` is also outside the default Zsh model. mksh's unquoted equals signs are intentionally widened by the analyzer, so `. PATH=a:~/bin` can report and `printf '%s\n' --token TOKEN=a:~/bin` can stay quiet even when mksh passes those arguments literally.

Bash ANSI-C Unicode escapes can occupy one field without resolving to exact text. `no-eval` still reports a locale-dependent path such as `. ./$'\u00e9'/lib.sh`. `no-secret-flags` still requires exact text to distinguish literal values from empty arguments and other flags, so `printf '%s\n' --token $'\u00e9'` can stay quiet.
