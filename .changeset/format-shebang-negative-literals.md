---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
'@eslint-sh/ast-services': patch
---

Refuse formatting source with literal vertical tabs or form feeds rather than changing string values, and decode byte-valued filenames in formatting errors. Do not credit strict-mode flags from relative env interpreters or space-separated --split-string shebangs; reject that long shebang form when recognizing the interpreter. Report negative hexadecimal, octal, and base-prefixed integer array indices for older Bash targets, while ignoring zero and invalid integer spellings.

Refuse printed ESLint replacements containing literal vertical tabs or form feeds with TypeError,
including values introduced by an edited syntax tree. Credit shell flags in GNU env's
`--split-string=bash -eu` shebang form. The low-level `/syntax` printer remains unchanged.
