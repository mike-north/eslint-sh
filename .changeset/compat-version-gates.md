---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

Add the first version-compat rules, `sh/compat/no-associative-arrays` and `sh/compat/no-mapfile`, and make `languageOptions.shellVersion` meaningful. Both rules report a Bash 4.0 feature when the file targets an older Bash (for example `shellVersion: "3.2"`, the Bash macOS ships) or `dialect: "posix"`. `no-associative-arrays` reports `declare -A` and `typeset -A` and suggests moving keyed lookups into `jq`. `no-mapfile` reports `mapfile` and `readarray`, and for `mapfile -t NAME` offers a suggestion that rewrites it as a `while IFS= read -r` loop that fills the same array. An unset `shellVersion` means the newest Bash, so neither rule reports until you set one. Versions compare numerically (`"3.10"` is older than `"4.0"`). No preset enables these rules yet. See `docs/compat.md`.
