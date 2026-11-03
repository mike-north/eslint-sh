# Built-in rules

eslint-sh enforces shell script conventions and contracts. Run shellcheck alongside it for
general shell correctness checks. Start with `sh.configs.recommended`; use
`sh.configs['agent-authored']` for machine-written scripts that people review. Both presets
include the shell language and plugin registration; extend them under your own `files` globs.
See the [canonical quickstart](https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-sh/README.md).

| Rule                                                         | Configs                         | Autofix                                         | Suggestions | Purpose                                                                                  |
| ------------------------------------------------------------ | ------------------------------- | ----------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------- |
| [`sh/max-script-complexity`](./max-script-complexity.md)     | `agent-authored`                | No                                              | No          | Cap a script's function count, nesting depth and statement count.                        |
| [`sh/no-dynamic-invocation`](./no-dynamic-invocation.md)     | `agent-authored`                | No                                              | No          | Require each executed command to be statically identifiable, including through wrappers. |
| [`sh/no-eval`](./no-eval.md)                                 | `recommended`, `agent-authored` | No                                              | No          | Disallow `eval` and sourcing a path that is not a static literal.                        |
| [`sh/no-secret-flags`](./no-secret-flags.md)                 | `recommended`, `agent-authored` | No                                              | No          | Flag literal secrets passed through command-line flags.                                  |
| [`sh/no-undeclared-commands`](./no-undeclared-commands.md)   | `agent-authored`                | No                                              | No          | Require external command usage to be declared through your convention.                   |
| [`sh/no-unused-declarations`](./no-unused-declarations.md)   | `agent-authored`                | Yes (when the convention provides an edit hook) | No          | Remove command declarations that a fully understood script does not use.                 |
| [`sh/require-network-wrapper`](./require-network-wrapper.md) | `agent-authored`                | No                                              | No          | Require network commands to run through your configured wrapper.                         |
| [`sh/require-shebang`](./require-shebang.md)                 | `recommended`, `agent-authored` | Yes (missing shebang only)                      | No          | Require a recognized shell interpreter on line 1.                                        |
| [`sh/require-strict-mode`](./require-strict-mode.md)         | `recommended`, `agent-authored` | Yes (when insertion satisfies the rule)         | No          | Require strict-mode options near the start of the script.                                |

`recommended` enables `no-secret-flags` at `warn` and its other rules at `error`.
`agent-authored` enables all nine rules at `error`. No built-in rule currently offers editor
suggestions; the Autofix column describes edits available through `eslint --fix`.

`no-undeclared-commands` and `no-unused-declarations` report nothing until you bind
`settings.sh.declarationConvention` (see [declaration conventions](../declaration-conventions.md)).
`require-network-wrapper` reports nothing until you set its `wrapper` option (see
[wrapper rules](../wrapper-rules.md)). Each linked rule page documents its options, limitations,
and relationship to shellcheck.
