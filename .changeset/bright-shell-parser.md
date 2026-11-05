---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Adopt sh-ast 0.9.0, based on mvdan/sh v3.13.1 with maintained patches and built with Go 1.26.10. Unicode U+0080 and U+0081 preserve later source text; excessive native nesting produces a fatal resource-limit diagnostic without a partial tree, and flat comment runs have no comment-count limit. Pending here-document bodies attach to their original command when the operator line opens a subshell, including `( :`; command-substitution scope is unchanged.

Command analysis follows absolute-path utility wrappers, while `command`, `exec`, and wrappers marked `shellBuiltin: true` require exact names. An executable with a builtin's basename keeps its arguments opaque, preventing false command-policy and dependency findings. Interpreter command strings remain `embedded-command`, with interpreter dependencies, explicit secret-sink allowances, declaration-splitting suggestions and configured interpreter policies preserved.

The container entrypoint example retains absolute privilege-wrapper warnings and finds root-only commands through absolute `env`. Recommended, bash-3.2 and posix-portable findings and parser diagnostics are unchanged on the same pinned 16-project corpus. Changes to findings on hand-written fixtures and the parser minor require minor releases of both packages.
