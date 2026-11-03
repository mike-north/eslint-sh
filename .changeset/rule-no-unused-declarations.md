---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/no-unused-declarations` rule. With a declaration convention bound in `settings.sh.declarationConvention`, it reports each declaration of a command the script never uses, once, at the declaration's range. Usage is computed exactly as `sh/no-undeclared-commands` computes it, so the two rules never disagree: builtins, functions defined in the file and dynamic command words are not used commands, and wrappers count along with the command they run. The `transparentWrappers` option adds your own wrappers, so with `['with-retry']`, `with-retry curl` uses `curl`. When the convention provides a `removeDeclaration` hook, each report carries that hook's fix: with `commentPragma`, fixing `# uses: jq curl` when only `jq` is used yields `# uses: jq`, and a line whose names are all unused is removed. Without the hook, the rule reports with no fix. With no convention bound, the rule reports nothing. It is not part of any shipped config.
