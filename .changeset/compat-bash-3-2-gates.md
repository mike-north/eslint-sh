---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Complete the bash-3.2 version-compat rules with `sh/compat/no-case-modification` (`${v,,}`, `${v^^}` and the first-character forms, with a `tr` alternative; Bash 4.0), `sh/compat/no-negative-array-index` (`${arr[-1]}`, `arr[-1]=x`; Bash 4.3; suggests a `${#arr[@]}`-based index for bare reads), `sh/compat/no-declare-g` (`declare -g`, `typeset -g`; Bash 4.2), `sh/compat/no-coproc` (`coproc`; Bash 4.0) and `sh/compat/no-lastpipe-semantics` (`shopt -s lastpipe`; Bash 4.2). Like the other `compat/*` rules they report only when `shellVersion` is set below the feature's minimum or `dialect` is `"posix"`, and no preset enables them yet. See `docs/compat.md`.
