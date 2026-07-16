---
'@eslint-sh/bridge': minor
---

Add `@eslint-sh/bridge`: a synchronous shell-script parser backed by mvdan/sh v3.13.1 via a
Go/WASM shim, producing a normalized, UTF-16-safe AST (`parseSync`, `ParseOptions`, `ShNode`,
`ShFile`, `visitorKeys`, `walk`, `ShParseError`). Productizes the bridge spike per
`design/PACKAGES.md` and `design/ARCHITECTURE.md`; no ESLint dependency.
