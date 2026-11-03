---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/no-unused-declarations` rule. With a declaration convention bound in `settings.sh.declarationConvention`, it reports each declaration of a command the script never uses, once, at the declaration's range. The fix deletes declarations, so the rule reports only names the script certainly doesn't run:

- A file reports nothing when it may run code the rule can't read: a dynamic command word (`"$cmd"`, `"$@"`, a loop variable, `$(…)` in command position), `bash -c`, `sh -c` or `env -S` (also run by path, as in `/bin/bash -c`, or handed to another command, as in `xargs sh -c` or `find -exec sh -c`), `eval`, a `trap` whose action is a code string, sourcing a file (`.` or `source`), or a shell that reads its code from standard input (`curl x | bash`, `bash < script`). `sh/no-dynamic-invocation` reports the dynamic command words and embedded command strings.
- A name is used when the script runs it as a command, counted exactly as `sh/no-undeclared-commands` counts it, including through wrappers.
- A name is also used when it is a whole argument word of any command (`xargs jq`, `find -exec jq {} \;`).
- A path also uses its basename (`/usr/bin/jq` uses `jq`).

The `transparentWrappers` option adds your own wrappers. When the convention provides a `removeDeclaration` hook, each report carries that hook's fix: with `commentPragma`, fixing `# uses: jq curl` when only `jq` is used yields `# uses: jq`, and a line whose names are all unused is removed. Without the hook, the rule reports with no fix. With no convention bound, the rule reports nothing. It is not part of any shipped config.
