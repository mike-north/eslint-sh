/**
 * Regression test for the Go-side arity guard in `shim/main.go`'s
 * `parseShell`.
 *
 * `parseShell` used to index `args[0]`/`args[1]`/`args[2]` unchecked. A
 * wrong-arity call (e.g. only 2 arguments) panics inside Go's WASM scheduler
 * — a panic that `wasm_exec.js`'s `Go._resume()` has no matching try/catch
 * for — which permanently wedges the shared, lazily-instantiated WASM
 * instance `wasm-instance.ts` reuses across calls (see design/ARCHITECTURE.md,
 * "Synchronous parse: solved, two mechanisms"): every later `parseSync` call
 * would then fail too, not just the malformed one. `parseShell` now returns a
 * clean error envelope for a wrong-arity call instead of panicking.
 *
 * This talks to the real WASM instance (no mocking) because the guard being
 * tested lives in the compiled Go shim, not in TypeScript.
 */
import { describe, expect, it } from 'vitest';
import { parseSync } from '../src/index.js';

describe('WASM shim arity guard', () => {
  it('returns a clean error envelope for a wrong-arity call, and the shared instance keeps working afterward', () => {
    // Trigger lazy WASM instantiation via a normal parse first, same as any
    // other caller would.
    const before = parseSync('echo hi');
    expect(before.type).toBe('File');

    const parseFn = globalThis.__eslint_sh_parse;
    expect(parseFn).toBeDefined();
    if (!parseFn) {
      throw new Error('unreachable: asserted defined above');
    }

    // Deliberately call with 2 arguments instead of 3 — the scenario this
    // guard exists for. Cast around the 3-required-string-argument type: an
    // intentionally-wrong-arity call can't be expressed through the normal
    // signature.
    const wrongArityCall = parseFn as unknown as (text: string, dialect: string) => string;
    const raw = wrongArityCall('echo hi', 'bash');
    // Shape-checked directly against the JSON string rather than parsed and
    // cast, to avoid asserting on more of the envelope's shape than this
    // test cares about.
    expect(raw).toContain('expected 3 arguments');
    expect(raw).not.toContain('"file"');
    expect(raw).not.toContain('"parseError"');

    // The actual regression being guarded against: the shared instance must
    // not be wedged by the malformed call above.
    const after = parseSync('echo hi');
    expect(after.type).toBe('File');
  });
});
