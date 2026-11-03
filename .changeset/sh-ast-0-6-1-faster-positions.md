---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Lint shell files faster by requiring sh-ast 0.6.1, which sends parse positions from its WebAssembly parser to JavaScript in a more compact form. On a 700-line script, a warm `Linter.verify` drops from about 57 ms to about 39 ms (median of three runs on the same machine). Lint results, node locations and the public API are unchanged.
