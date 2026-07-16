import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../shim/wasm_exec.js';
// Type-only side-effect import: pulls `wasm-globals.d.ts`'s `declare global`
// augmentation (the `Go` constructor and `__eslint_sh_parse`) into any
// program that includes this file, even for tools (e.g. tsd) that compute
// their own root-file set from import graphs rather than directory globbing.
import type {} from './wasm-globals.js';
import { ShBridgeInternalError } from './errors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// `shim/` is a sibling of both `src/` (test-time) and `dist/` (build-time).
const wasmPath = path.join(here, '..', 'shim', 'eslint-sh.wasm');

let wasmModule: WebAssembly.Module | undefined;
let goInstance: WebAssembly.Instance | undefined;

/**
 * Instantiates the WASM shim synchronously in Node, exactly once, and
 * reuses the instance across parses (see design/ARCHITECTURE.md,
 * "Synchronous parse: solved, two mechanisms"). Node imposes no size limit
 * on synchronous `WebAssembly.Module` compilation — that restriction is
 * browser-main-thread-only.
 */
function ensureInstance(): void {
  if (goInstance) return;
  wasmModule ??= new WebAssembly.Module(fs.readFileSync(wasmPath));
  const go = new Go();
  const instance = new WebAssembly.Instance(wasmModule, go.importObject);
  void go.run(instance);
  goInstance = instance;
}

/**
 * Calls into the WASM shim's registered parse function, instantiating it on
 * first use.
 *
 * @internal
 */
export function callParse(text: string, dialect: string, filename: string): string {
  ensureInstance();
  const parseFn = globalThis.__eslint_sh_parse;
  if (!parseFn) {
    throw new ShBridgeInternalError('bridge: WASM shim did not register __eslint_sh_parse');
  }
  return parseFn(text, dialect, filename);
}
