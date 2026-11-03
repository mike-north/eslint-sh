---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the `sh/no-eval` rule. It reports every `eval`, including `eval "literal"` and `eval` reached through a wrapper such as `command eval` or `builtin eval`, because code that `eval` runs can't be statically reviewed. It also reports `source <path>` and `. <path>` when the path is not a static literal, such as `source "$DIR/lib.sh"` or `. $(pick)`. The rule has no options, no autofix, and no suggestions, and no shipped config enables it yet.
