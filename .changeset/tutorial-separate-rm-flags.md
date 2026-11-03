---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Fix the shipped custom-rule tutorial example to detect recursive and force short flags across separate words before `--`, while preserving static-word resolution and respecting flag case.
