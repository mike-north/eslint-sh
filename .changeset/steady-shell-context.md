---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Upgrade to `sh-ast` 0.13, based on mvdan/sh 3.14.1, and `sh-analysis` 0.3. Function context frames in `getCommandInventory()` now expose a `names` array in declaration order, which is empty for anonymous functions. Update custom rules to read `frame.names` in place of `frame.name`.

`no-dynamic-invocation` now honors `allowInFunctions` when any declared Zsh function name matches. Command inventory uses the updated analysis of tilde expansion, glob patterns, and locale-sensitive escapes.

Match propagated parser errors by `code`. Analysis can throw parser errors from its own installed copy of `sh-ast`, which has separate error constructors.

Recognize escaped literal descriptors in `require-tty-guard`, escaped nonempty array members in `compat/no-nounset-empty-array`, and escaped declaration flags in `no-masked-exit-status` suggestions. `require-tty-guard` requires a known duplication target before treating fd 0 as explicitly redirected.

Built-in rules resolve words using their AST positions. Escaped declaration flags and conditional operands retain their literal meaning, and `require-tty-guard` recognizes a literal Zsh coprocess target in `<&p`. For custom rules, `resolveWord()` keeps its conservative default outside command arguments. To resolve an escaped assignment value like `a\ b` in `label=a\ b`, pass `{ context: 'assignment-value' }` explicitly.
