---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
'@eslint-sh/ast-services': patch
---

Refuse formatting source with literal vertical tabs or form feeds rather than changing string values, and decode byte-valued filenames in formatting errors. Do not credit strict-mode flags from relative env interpreters or space-separated --split-string shebangs; reject that long shebang form when recognizing the interpreter. Report negative hexadecimal, octal, and base-prefixed integer array indices for older Bash targets, while ignoring zero and invalid integer spellings.
