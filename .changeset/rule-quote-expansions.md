---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/quote-expansions` rule. It reports an unquoted parameter expansion or command substitution (`rm $file`, `echo $(date)`, `echo $@`) in a word the shell splits and globs: command arguments, `for` and `select` lists, array literal elements, and redirect targets other than here-documents. It does not report `[[ ]]` operands, assignment values, `case` words and patterns, arithmetic, single-word specials such as `$?` and `$#`, here-document bodies, or expansions already in double quotes. Under the `zsh` dialect it reports only command substitutions, because zsh does not split unquoted parameters by default. Each report offers a suggestion that wraps the expansion in double quotes. The rule never autofixes, because a script may rely on the splitting. `sh.configs.recommended` enables it at `warn` and `sh.configs['agent-authored']` at `error`, so scripts linted with either preset can get new findings. If you run shellcheck, which reports the same problem as SC2086, you can disable this rule.
