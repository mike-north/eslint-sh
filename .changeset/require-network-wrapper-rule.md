---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add `createWrapperRule`, a factory for "command X must be run through wrapper Y" rules, and the `sh/require-network-wrapper` rule built with it. A rule pack calls `createWrapperRule({ commands, wrapper, subcommands })` to get a rule for the `sh/sh` language that reports (`unwrappedCommand`) every listed command not run through the wrapper. Wrapping is decided from the transparent-wrapper chain, so `retry sudo curl x` is wrapped and `sudo curl x` is not. A `WrapperSpec` wrapper declares the wrapper's own options (`retry -n 3 curl x`). Commands inside `$(…)` are checked, and a command that is not statically known is never reported.

`sh/require-network-wrapper` checks `curl`, `wget`, `nc`, `ssh`, `scp`, `rsync`, and `git` (only `fetch`, `clone`, `pull`, and `push`, after git's global options, so `git -C dir fetch` reports). Its options are `wrapper`, `commands`, and `alsoTreatAsNetwork`. The wrapper has no default: without a `wrapper` option the rule reports nothing. The rule is not in any preset config yet. `WrapperSpec` is now re-exported from `sh-ast/analyze`. See `docs/wrapper-rules.md`.
