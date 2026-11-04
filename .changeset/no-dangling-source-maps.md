---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
---

Stop publishing source maps. The `.js.map` and `.d.ts.map` files pointed at `../src/*.ts`, which the packages never shipped, so debuggers and "go to definition" landed on missing files. The packages now ship plain `dist/*.js` (readable `tsc` output with comments kept) and `dist/*.d.ts`, and stack traces name those shipped files directly.
