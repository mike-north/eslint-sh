---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/no-undeclared-commands` rule. With a declaration convention bound in `settings.sh.declarationConvention`, it reports each external command a script uses but does not declare, once, at the word naming the command in its first use. Usage covers every command whose name is known from the source, wherever it appears, including inside `$(…)`. It excludes dynamic command words, functions defined in the file, and the builtins of the file's `dialect`: the bash builtins for `bash`, the bash builtins plus bats-core's helpers (`run`, `load`, `skip`, …) for `bats`, and the POSIX special and regular built-ins plus `echo`, `printf`, `test` and `[` for `posix`. Transparent wrappers count along with the command they run, so `sudo rsync` uses both. In `bats` files, `run curl` uses `curl`. The `transparentWrappers` option adds your own wrappers, so with `['with-retry']`, `with-retry curl` also uses `curl`. With no convention bound, the rule reports nothing. It is not part of any shipped config.
