---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Fix two inaccurate examples in the README's Troubleshooting section: the dialect example now
shows a construct that genuinely fails under `dialect: 'posix'` (a bash array literal) with its
real error message, and the missing-`language` entry now documents both real failure modes you
can hit (a silent fallback to JS parsing, or a hard crash) along with their exact error text and
the one-line fix.
