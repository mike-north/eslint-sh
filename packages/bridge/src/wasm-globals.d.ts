// Ambient declarations for the vendored Go WASM runtime glue at
// `../shim/wasm_exec.js` (copied verbatim from `go env GOROOT`/lib/wasm/).
// It is a plain script with no ES module exports: importing it for its side
// effects attaches `globalThis.Go`, and `packages/bridge/shim/main.go`
// registers `globalThis.__eslint_sh_parse` once the Go runtime starts.

declare module '*/shim/wasm_exec.js';

declare global {
  /** Minimal shape of the runtime instance created by `new Go()`. */
  interface GoWasmRuntime {
    importObject: WebAssembly.Imports;
    run: (instance: WebAssembly.Instance) => Promise<void>;
    exited: boolean;
  }

  /** Constructor for the vendored runtime, attached as `globalThis.Go`. */
  type GoConstructor = new () => GoWasmRuntime;

  var Go: GoConstructor;

  /** Registered by `shim/main.go` via `js.Global().Set` once the runtime starts. */
  var __eslint_sh_parse: ((text: string, dialect: string, filename: string) => string) | undefined;
}

export {};
