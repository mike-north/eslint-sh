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
| [`sh/compat/no-associative-arrays`](./compat/no-associative-arrays.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `declare -A` / `typeset -A` when the target shell lacks associative arrays. |
| [`sh/compat/no-case-modification`](./compat/no-case-modification.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `${v^^}`, `${v,,}` and variants when the target shell lacks them, pointing at `tr`. |
| [`sh/compat/no-coproc`](./compat/no-coproc.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `coproc` when the target shell lacks it. |
| [`sh/compat/no-declare-g`](./compat/no-declare-g.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `declare -g` / `typeset -g` when the target shell lacks the option. |
| [`sh/compat/no-double-bracket`](./compat/no-double-bracket.md) | `posix-portable` | No | No | Disallow `[[ … ]]` when the target shell is POSIX sh, pointing at `[` and `case`. |
| [`sh/compat/no-lastpipe-semantics`](./compat/no-lastpipe-semantics.md) | `bash-3.2`, `posix-portable` | No | No | Disallow `shopt -s lastpipe` when the target shell lacks the option. |
| [`sh/compat/no-let`](./compat/no-let.md) | `posix-portable` | No | No | Disallow `let` when the target shell is POSIX sh, pointing at arithmetic expansion. |
| [`sh/compat/no-mapfile`](./compat/no-mapfile.md) | `bash-3.2`, `posix-portable` | No | Yes | Disallow `mapfile` / `readarray` when the target shell lacks them, suggesting a read loop. |
| [`sh/compat/no-negative-array-index`](./compat/no-negative-array-index.md) | `bash-3.2`, `posix-portable` | No | Yes | Disallow negative array subscripts when the target shell lacks them, suggesting a length-based index. |
| [`sh/compat/no-source`](./compat/no-source.md) | `posix-portable` | No | Yes | Disallow `source` when the target shell is POSIX sh, suggesting `.`. |
| [`sh/max-script-complexity`](./max-script-complexity.md) | `agent-authored` | No | No | Cap a script's function count, nesting depth and statement count. |
| [`sh/no-dynamic-invocation`](./no-dynamic-invocation.md) | `agent-authored` | No | No | Require each executed command to be statically identifiable, including through wrappers. |
| [`sh/no-eval`](./no-eval.md) | `recommended`, `agent-authored` | No | No | Disallow `eval` and sourcing a path that is not a static literal. |
| [`sh/no-secret-env-reads`](./no-secret-env-reads.md) | `agent-authored` | No | No | Flag reads of secret-shaped environment variables outside allowed sinks. |
| [`sh/no-secret-flags`](./no-secret-flags.md) | `recommended`, `agent-authored` | No | No | Flag literal secrets passed through command-line flags. |
| [`sh/no-unchecked-cd`](./no-unchecked-cd.md) | `recommended`, `agent-authored` | No | Yes | Require the failure of `cd`, `pushd` and `popd` to be checked. |
| [`sh/no-undeclared-commands`](./no-undeclared-commands.md) | `agent-authored` | No | No | Require external command usage to be declared through your convention. |
| [`sh/no-unused-declarations`](./no-unused-declarations.md) | `agent-authored` | Yes (when the convention provides an edit hook) | No | Remove command declarations that a fully understood script does not use. |
| [`sh/prefer-local`](./prefer-local.md) | `agent-authored` | Yes (declaration inserted at the top of the function body) | No | Require variables assigned in a function to be declared `local`. |
| [`sh/quote-expansions`](./quote-expansions.md) | `recommended`, `agent-authored` | No | Yes | Require double quotes around expansions in words the shell splits and globs. |
| [`sh/require-network-wrapper`](./require-network-wrapper.md) | `agent-authored` | No | No | Require network commands to run through your configured wrapper. |
| [`sh/require-shebang`](./require-shebang.md) | `recommended`, `agent-authored` | Yes (missing shebang only) | No | Require a recognized shell interpreter on line 1. |
| [`sh/require-strict-mode`](./require-strict-mode.md) | `recommended`, `agent-authored`, `posix-portable` (with set -eu) | Yes (when insertion satisfies the rule) | No | Require strict-mode options near the start of the script. |
| [`sh/require-tty-guard`](./require-tty-guard.md) | `agent-authored` | No | Yes | Require `read`, `select` and configured interactive commands to be guarded by a TTY test or supplied input. |
| [`sh/shebang-matches-dialect`](./shebang-matches-dialect.md) | `recommended`, `agent-authored`, `posix-portable` | No | No | Require the shebang to name the same kind of shell (bash or POSIX) as `languageOptions.dialect`. |

`recommended` enables `no-secret-flags` and `quote-expansions` at `warn` and its other rules at
`error`. `agent-authored` enables every rule above except the gated `compat/*` rules, all at `error`. `compat/no-mapfile`,
`compat/no-negative-array-index`, `compat/no-source`, `no-unchecked-cd`, `quote-expansions` and `require-tty-guard`
offer editor suggestions, which you apply one at a time from your editor; the Autofix column
describes edits available through `eslint --fix`. `quote-expansions` suggests quoting instead of
fixing because only the script's author knows whether the splitting was intended.

The version-gated `compat/*` rules (`compat/no-associative-arrays`, `compat/no-case-modification`, `compat/no-coproc`, `compat/no-declare-g`, `compat/no-lastpipe-semantics`, `compat/no-mapfile`, `compat/no-negative-array-index`) report
shell features that your target shell lacks, as set by `languageOptions.shellVersion` and
`dialect`. They report nothing when `shellVersion` is unset, so the `bash-3.2` preset sets it to `3.2`
and the `posix-portable` preset sets `dialect: "posix"`; each enables all of them.
See [version compatibility](../compat.md). `compat/*` means target gates only; `shebang-matches-dialect`
compares the file with your config whatever the target, so it lives outside that namespace. `posix-portable` also enables
`shebang-matches-dialect`, `require-strict-mode` (as `set -eu`) and the POSIX-only gates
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
