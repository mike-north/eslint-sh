---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Adopt sh-ast 0.8.0, based on mvdan/sh v3.13.1 with maintained patches and built with Go 1.26.10. Unicode characters U+0080 and U+0081 now preserve the full source instead of causing truncation or false syntax errors. Excessive native parser nesting produces a fatal resource-limit diagnostic without a partial tree; flat comment runs have no comment-count limit.

Command analysis follows absolute-path transparent wrappers and exposes interpreter command strings as `embedded-command`, retaining the interpreter in the chain. This adds findings for previously missed absolute wrappers and interpreter paths, including `no-eval`, `no-unchecked-cd`, compatibility rules and `no-dynamic-invocation`, and lets later commands after Unicode text be linted. Interpreter dependencies, configured secret sinks and existing declaration-splitting suggestions remain intact. The recommended preset's findings and parser diagnostics match on the pinned 16-project corpus.

The container entrypoint example retains privilege-wrapper warnings and configured interpreter policies, and now detects root-only commands through absolute `env` wrappers.

Declaration-status checks retain bare in-process `command` and `builtin` semantics; an external executable with either basename is not treated as a declaration wrapper.
