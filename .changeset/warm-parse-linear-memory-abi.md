---
'@eslint-sh/bridge': minor
---

Cut warm-parse latency roughly 3.4x (700-line fixture: ~97 ms → ~29 ms, p50, local measurement)
and `eslint-sh.wasm` size ~7% (~4.10 MB → ~3.82 MB). The WASM shim's return path now uses
linear-memory exports (`alloc`/`process`/`free` + `TextDecoder`) instead of `syscall/js`, and the
AST encoder (`shim/internal/nodeencode`, a performance fork of `mvdan.cc/sh/v3/syntax/typedjson`'s
encode path — the actual dominant cost, per profiling) caches its per-node-type synthetic struct
shape instead of rebuilding it per node instance. `eslint-sh.wasm` is now also optimized with
`wasm-opt -Oz` as part of the build. All of this is internal ABI/build-toolchain — `parseSync`'s
signature, the normalized AST shape, and the error taxonomy are unchanged.
