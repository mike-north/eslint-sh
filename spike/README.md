# eslint-sh bridge spike

A working end-to-end proof, built and run 2026-07-15 against ESLint 10.7.0, @eslint/core 1.2.1, @eslint/plugin-kit 0.7.2, mvdan/sh v3.13.1, Go 1.26.5, Node 22.

## What it proves

1. **Synchronous parse from a Go WASM module** — no async anywhere in the `Language.parse()` path. `fs.readFileSync` + `new WebAssembly.Module` + `new WebAssembly.Instance`, then a syscall/js-registered function called synchronously. The instance is reused across parses (unlike sh-syntax, which re-instantiates per call).
2. **sh-syntax as published cannot power a linter** — its plain-`encoding/json` serialization reduces interface-typed children to bare positions (`echo hi` → `Cmd: {Pos, End}`, no CallExpr, no args). The shim here uses mvdan's `syntax/typedjson` instead, which emits `"Type"` discriminators. This finding is why eslint-sh ships its own shim.
3. **The typedjson contract**: `Type` appears only on interface-typed nodes; struct-typed nodes (`Stmt`, `Word`, `Comment`, …) need types injected from a static schema. The schema in `bridge.mjs` is hand-written for the spike and was promptly bitten by a missing `DeclClause.Variant` — the production plan generates it (and `visitorKeys`) from the Go structs.
4. **Multibyte-safe ranges**: mvdan emits byte offsets and byte-counting columns; the bridge builds a byte→UTF-16 map and converts both. Verified: `code.slice(range[0], range[1])` reproduces node text containing emoji/accents exactly, and autofixes after multibyte content land correctly.
5. **Real ESLint integration**: flat config, `language: "spike/sh"`, a fixable rule, `verify` and `verifyAndFix` — correct positions, correct fixes.
6. **Disable directives for free**: `# eslint-disable-next-line spike/prefer-printf -- reason` suppresses via `getDisableDirectives()`, and `reportUnusedDisableDirectives` reports unused ones with no extra code.
7. **Parse errors surface properly**: fatal lint message with mvdan's precise position, no crash.
8. **Known perf gap with a known fix**: 700-line file ≈ 280 ms warm, dominated by syscall/js string marshaling of 881 KB JSON (JSON.parse 16 ms, normalize 21 ms). Fix path: linear-memory return ABI (as sh-syntax uses) + compact positions; binary is 4 MB with standard Go vs sh-syntax's 720 KB TinyGo build.

## Files

`shim/main.go` — the Go WASM shim (parse + typedjson). `shim/eslint-sh.wasm` — prebuilt. `bridge.mjs` — sync instantiation, normalization, byte→UTF-16. `language.mjs` — ShellLanguage, ShellSourceCode (traverse via VisitNodeStep, disable directives, selector class `:command`), and the demo `prefer-printf` rule. `lint-test.mjs`, `robustness-test.mjs`, `perf-test.mjs` — the proofs above.

## Run it

```sh
npm i eslint @eslint/core @eslint/plugin-kit   # Node 22+
node lint-test.mjs
node robustness-test.mjs
node perf-test.mjs
```

Rebuild the wasm (needs Go ≥1.25): `cd shim && GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o eslint-sh.wasm .` (and copy `$(go env GOROOT)/lib/wasm/wasm_exec.js` beside it).
