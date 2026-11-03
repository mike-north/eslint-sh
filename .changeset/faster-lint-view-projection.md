---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Lint each shell file faster. Building the lint tree now uses per-node-type field plans computed once, maps UTF-8 byte offsets to source positions with a precomputed table instead of encoding every character, and records comments while the tree is built instead of walking it a second time. The tree, node locations and inline-directive behavior are unchanged.
