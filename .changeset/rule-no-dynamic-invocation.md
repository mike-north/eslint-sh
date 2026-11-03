---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/no-dynamic-invocation` rule. It reports every command whose executed command can't be statically determined, such as `"$cmd" args`, `${tool} x`, `$(pick-tool) x`, `"${cmd[@]}"`, `exec "$@"` and `sudo -u x "$prog"`, including commands nested in command substitutions. Wrappers such as `time`, `sudo`, `env` and `exec` are followed to the command they run, so `time ls` is clean. Commands that run a string of shell code, such as `bash -c "$x"` or `sh -c '…'`, report with a separate `embeddedCommand` message. Option `allowInFunctions` exempts dynamic invocations inside named dispatcher functions, and option `allowWrappers` adds project wrappers, such as `with-retry`, to the wrappers that are followed. The rule has no autofix or suggestions, and no shipped config enables it yet.
