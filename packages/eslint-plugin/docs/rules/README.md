# Built-in rules

eslint-sh enforces shell script conventions and contracts. Run shellcheck alongside it for
general shell correctness checks. Start with `sh.configs.recommended`; use
`sh.configs['agent-authored']` for machine-written scripts that people review, and
`sh.configs['bash-3.2']` or `sh.configs['posix-portable']` for a Bash 3.2 or POSIX `sh`
deployment target. Every preset includes the shell language and plugin registration; extend them
under your own `files` globs. See [running eslint-sh beside shellcheck](../shellcheck.md).
See the [canonical quickstart](https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-sh/README.md).

| Rule | Configs | Autofix | Suggestions | Purpose |
| ---- | ------- | ------- | ----------- | ------- |
| [`sh/compat/no-append-all-redirect`](./compat/no-append-all-redirect.md) | `bash-3.2`, `posix-portable` | No | Yes | Disallow the `&>>` redirection when the target shell lacks it, suggesting `>> file 2>&1`. |
| [`sh/compat/no-associative-arrays`](./compat/no-associative-arrays.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `declare -A` / `typeset -A` when the target shell lacks associative arrays. |
| [`sh/compat/no-brace-sequence-padding-step`](./compat/no-brace-sequence-padding-step.md) | `bash-3.2`, `posix-portable` | No | No | Disallow zero-padded (`{01..10}`) and stepped (`{1..10..2}`) brace sequences when the target shell lacks them, pointing at a counting loop. |
| [`sh/compat/no-case-attributes`](./compat/no-case-attributes.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `declare -l` / `declare -u` (and `typeset`, `local`) when the target shell lacks them, pointing at `tr`. |
| [`sh/compat/no-case-fallthrough`](./compat/no-case-fallthrough.md) | `bash-3.2`, `posix-portable` | No | No | Disallow the `case` terminators `;&` and `;;&` when the target shell lacks them. |
| [`sh/compat/no-case-modification`](./compat/no-case-modification.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `${v^^}`, `${v,,}` and variants when the target shell lacks them, pointing at `tr`. |
| [`sh/compat/no-coproc`](./compat/no-coproc.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `coproc` when the target shell lacks it. |
| [`sh/compat/no-declare-g`](./compat/no-declare-g.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `declare -g` / `typeset -g` when the target shell lacks the option. |
| [`sh/compat/no-double-bracket`](./compat/no-double-bracket.md) | `posix-portable` | No | No | Disallow `[[ … ]]` when the target shell is POSIX sh, pointing at `[` and `case`. |
| [`sh/compat/no-epoch-variables`](./compat/no-epoch-variables.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `$EPOCHSECONDS` / `$EPOCHREALTIME` when the target shell lacks them. |
| [`sh/compat/no-fd-variable`](./compat/no-fd-variable.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `{varname}` descriptor redirections (`exec {fd}>file`) when the target shell lacks them. |
| [`sh/compat/no-globstar`](./compat/no-globstar.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `shopt -s globstar` when the target shell lacks the option, pointing at `find`. |
| [`sh/compat/no-lastpipe-semantics`](./compat/no-lastpipe-semantics.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `shopt -s lastpipe` when the target shell lacks the option. |
| [`sh/compat/no-let`](./compat/no-let.md) | `posix-portable` | No | No | Disallow `let` when the target shell is POSIX sh, pointing at arithmetic expansion. |
| [`sh/compat/no-mapfile`](./compat/no-mapfile.md) | `bash-3.2`, `posix-portable` | No | Yes | Disallow `mapfile` / `readarray` when the target shell lacks them, suggesting a read loop. |
| [`sh/compat/no-nameref`](./compat/no-nameref.md) | `bash-3.2`, `posix-portable` | No | No | Disallow namerefs (`declare -n`, `local -n`) when the target shell lacks them. |
| [`sh/compat/no-negative-array-index`](./compat/no-negative-array-index.md) | `bash-3.2`, `posix-portable` | No | Yes | Disallow negative array subscripts when the target shell lacks them, suggesting a length-based index. |
| [`sh/compat/no-nounset-empty-array`](./compat/no-nounset-empty-array.md) | None (opt-in) | No | Yes | Disallow whole-array expansions under `set -u` when the target shell aborts on an empty array, suggesting a guarded form. |
| [`sh/compat/no-parameter-transformation`](./compat/no-parameter-transformation.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `${v@op}` transformations when the target shell lacks the operator. |
| [`sh/compat/no-pipe-all`](./compat/no-pipe-all.md) | `bash-3.2`, `posix-portable` | No | Yes | Disallow the stderr-merging pipe (pipe-ampersand) when the target shell lacks it, suggesting an explicit `2>&1` before the pipe. |
| [`sh/compat/no-printf-time-format`](./compat/no-printf-time-format.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `printf`'s `%(fmt)T` date format when the target shell lacks it. |
| [`sh/compat/no-source`](./compat/no-source.md) | `posix-portable` | No | Yes | Disallow `source` when the target shell is POSIX sh, suggesting `.`. |
| [`sh/compat/no-test-v`](./compat/no-test-v.md) | `bash-3.2`, `posix-portable` | No | No | Disallow the `-v name` test (`[[ -v x ]]`, `test -v x`) when the target shell lacks it. |
| [`sh/compat/no-unicode-escape`](./compat/no-unicode-escape.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `\u` / `\U` escapes in `$'…'` when the target shell does not decode them to UTF-8. |
| [`sh/compat/no-wait-n`](./compat/no-wait-n.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `wait -n` when the target shell lacks it. |
| [`sh/max-script-complexity`](./max-script-complexity.md) | `agent-authored` | No | No | Cap a script's function count, nesting depth and statement count. |
| [`sh/no-dynamic-invocation`](./no-dynamic-invocation.md) | `agent-authored` | No | No | Require each executed command to be statically identifiable, including through wrappers. |
| [`sh/no-eval`](./no-eval.md) | `recommended`, `agent-authored` | No | No | Disallow `eval` and sourcing a path that is not a static literal. |
| [`sh/no-masked-exit-status`](./no-masked-exit-status.md) | `agent-authored` | No | Yes | Disallow `local`, `declare`, `typeset`, `export` and `readonly` with a value taken from a command substitution, which hides the command's exit status. |
| [`sh/no-secret-env-reads`](./no-secret-env-reads.md) | `agent-authored` | No | No | Flag reads of secret-shaped environment variables outside allowed sinks. |
| [`sh/no-secret-flags`](./no-secret-flags.md) | `recommended`, `agent-authored` | No | No | Flag literal secrets passed through command-line flags. |
| [`sh/no-unchecked-cd`](./no-unchecked-cd.md) | `recommended`, `agent-authored` | No | Yes | Require the failure of `cd`, `pushd` and `popd` to be checked. |
| [`sh/no-undeclared-commands`](./no-undeclared-commands.md) | `agent-authored` | No | No | Require external command usage to be declared through your convention. |
| [`sh/no-unused-declarations`](./no-unused-declarations.md) | `agent-authored` | Yes (when the convention provides an edit hook) | No | Remove command declarations that a fully understood script does not use. |
| [`sh/prefer-local`](./prefer-local.md) | `agent-authored` | Yes (declaration inserted at the top of the function body) | No | Require variables assigned in a function to be declared `local`. |
| [`sh/quote-expansions`](./quote-expansions.md) | `recommended`, `agent-authored` | No | Yes | Require double quotes around expansions in words the shell splits and globs. |
| [`sh/require-network-wrapper`](./require-network-wrapper.md) | `agent-authored` | No | No | Require network commands to run through your configured wrapper. |
| [`sh/require-shebang`](./require-shebang.md) | `recommended`, `agent-authored` | Yes (missing shebang only) | No | Require a recognized shell interpreter on line 1. |
| [`sh/require-strict-mode`](./require-strict-mode.md) | `recommended`, `agent-authored` | Yes (when insertion satisfies the rule) | No | Require strict-mode options near the start of the script. |
| [`sh/require-tty-guard`](./require-tty-guard.md) | `agent-authored` | No | Yes | Require `read`, `select` and configured interactive commands to be guarded by a TTY test or supplied input. |
| [`sh/shebang-matches-dialect`](./shebang-matches-dialect.md) | `recommended`, `agent-authored`, `posix-portable` | No | No | Require the shebang to name the same kind of shell (bash or POSIX) as `languageOptions.dialect`. |

`recommended` enables `no-secret-flags` and `quote-expansions` at `warn` and its other rules at
`error`. `agent-authored` enables every rule above except the gated `compat/*` rules, all at `error`. `compat/no-append-all-redirect`, `compat/no-mapfile`,
`compat/no-negative-array-index`, `compat/no-nounset-empty-array`, `compat/no-pipe-all`, `compat/no-source`, `no-masked-exit-status`, `no-unchecked-cd`, `quote-expansions` and `require-tty-guard`
offer editor suggestions, which you apply one at a time from your editor; the Autofix column
describes edits available through `eslint --fix`. `quote-expansions` suggests quoting instead of
fixing because only the script's author knows whether the splitting was intended.

The version-gated `compat/*` rules (`compat/no-append-all-redirect`, `compat/no-associative-arrays`, `compat/no-brace-sequence-padding-step`, `compat/no-case-attributes`, `compat/no-case-fallthrough`, `compat/no-case-modification`, `compat/no-coproc`, `compat/no-declare-g`, `compat/no-epoch-variables`, `compat/no-fd-variable`, `compat/no-globstar`, `compat/no-lastpipe-semantics`, `compat/no-mapfile`, `compat/no-nameref`, `compat/no-negative-array-index`, `compat/no-nounset-empty-array`, `compat/no-parameter-transformation`, `compat/no-pipe-all`, `compat/no-printf-time-format`, `compat/no-test-v`, `compat/no-unicode-escape`, `compat/no-wait-n`) report
shell features that your target shell lacks, as set by `languageOptions.minBashVersion` and
`dialect`. They report nothing when `minBashVersion` is unset, so the `bash-3.2` preset sets it to `3.2`
and the `posix-portable` preset sets `dialect: "posix"`. `bash-3.2` enables all except
`compat/no-nounset-empty-array`, which is opt-in for scripts using `set -u` on Bash below 4.4
with arrays that can really be empty; `posix-portable` omits that Bash-only check because it cannot fire there.
See [version compatibility](../compat.md). `compat/*` means target gates only; `shebang-matches-dialect`
compares the file with your config whatever the target, so it lives outside that namespace. `posix-portable` also enables
`shebang-matches-dialect` (to check the target against the declared interpreter) and the POSIX-only gates
`compat/no-double-bracket`, `compat/no-let` and `compat/no-source`, which report those constructs
under `dialect: "posix"` because they fail on dash. It does not report `local`, `echo -e` or the
other constructs listed under
[what `posix-portable` does not report](../compat.md#what-posix-portable-does-not-report).
To run these rules beside shellcheck, see [shellcheck](../shellcheck.md).

`no-undeclared-commands` and `no-unused-declarations` report nothing until you bind
`settings.sh.declarationConvention` (see [declaration conventions](../declaration-conventions.md)).
`require-network-wrapper` reports nothing until you set its `wrapper` option (see
[wrapper rules](../wrapper-rules.md)). Each linked rule page documents its options, limitations,
and relationship to shellcheck.

## Replacement and additive lists

For the secret rules, `patterns` replaces the defaults and `additionalPatterns` adds to the
replacement (or defaults when omitted). For the TTY and network wrapper rules, `commands` and
`additionalCommands` have the same relationship. An empty replacement removes defaults; an empty
addition changes nothing. Overlapping entries do not duplicate findings. Lists without defaults,
such as `allowedSinks`, retain their plain names. Shared wrapper settings follow their own contract.

## Regular-expression options

Every regular-expression source in a rule option is compiled with JavaScript's `u` flag
(Unicode). `sh/no-secret-flags` also uses `i`, preserving case-insensitive matching for
both default and custom patterns. `sh/no-secret-env-reads` and `sh/prefer-local` match
case-sensitively. The original name and pattern are used without lower-casing either.
Thus `patterns: ['token']` catches `--TOKEN` in `no-secret-flags`, but does not catch
`$GITHUB_TOKEN` in `no-secret-env-reads`. `allowPattern: '^g_'` exempts `g_cache`, but not
`G_cache`, in `prefer-local`. Sources are strings, without `/` delimiters or flag suffixes;
write `\\p{Lu}` in a JavaScript string to match an uppercase Unicode letter.

The shared compiler validates syntax with these actual flags, then applies the
[pattern-safety guard](./no-secret-flags.md#patterns-run-against-script-controlled-text).
All regex syntax errors, including `(`, fail when the enabled rule first runs on a file.
The error names the rule, option (including the array index) and pattern; ESLint reports
"Occurred while linting <file>" and exits with status 2.

Config resolution does not compile regex sources: `--print-config` will not catch any regex syntax errors.
The schemas still check option types and array lengths, but deliberately omit the `regex`
format. ESLint validates that format without flags, which would reject Unicode-valid sources
such as `^[\u{41}-\u{5A}]+$` (an uppercase-letter range under `u`). Keeping compilation in the
rule allows these sources and gives every syntax error the same first-rule-run timing.

Migration: sources accepted without `u` may now fail, including identity escapes such as
`\-` outside a character class, `\q` (also invalid inside `[\q]`), and incomplete quantifiers
such as `a{,5}`. Use `-`, `q` or `a\\{,5\\}` respectively in JavaScript strings for those
literal characters. An escaped hyphen **inside** a class (`[\-]`, written `'[\\-]'` in a
JavaScript string) remains valid. Unicode property escapes (`\p{Lu}`) and code point escapes
(`\u{1F510}`) now have their Unicode meaning in every regex option.
