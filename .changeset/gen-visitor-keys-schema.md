---
'@eslint-sh/bridge': minor
---

Generate the visitor-keys and child-type-schema tables (plus `ShNodes` node typings) from
mvdan/sh's `syntax` package struct definitions via a new `tools/gen-visitor-keys` Go program,
instead of hand-writing them. The hand-written `static-child-types.ts` module is removed; a
kitchen-sink golden test now exercises every reachable node type (including the
`DeclClause.Variant` regression) and fails if a future mvdan/sh bump adds a type the fixtures
don't cover.
