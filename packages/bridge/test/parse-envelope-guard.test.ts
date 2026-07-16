/**
 * Regression test for the `isResultEnvelope` type guard in `src/parse.ts`.
 *
 * The guard originally only checked `typeof value === 'object' && value !==
 * null`, which accepts arrays (`typeof [] === 'object'` in JS) as a valid
 * result envelope. A shim payload of `[]` or `[1, 2]` would then pass
 * through `isResultEnvelope` unrejected and fail later with a confusing
 * "neither a file nor an error" message (or worse, silently read `undefined`
 * off array indices) instead of the clear "unexpected payload shape" error.
 * The guard now also rejects arrays and non-plain objects up front.
 *
 * @see design/ARCHITECTURE.md — serialization contract between the WASM
 *   shim and `parseSync`
 */
import { describe, expect, it, vi } from 'vitest';

const callParse = vi.fn<(text: string, dialect: string, filename: string) => string>();

vi.mock('../src/wasm-instance.js', () => ({
  callParse: (text: string, dialect: string, filename: string) =>
    callParse(text, dialect, filename),
}));

describe('parseSync — regression: isResultEnvelope must reject arrays', () => {
  it('throws the payload-shape error when the shim returns a JSON array', async () => {
    callParse.mockReturnValueOnce('[]');
    const { parseSync } = await import('../src/index.js');
    expect(() => parseSync('echo hi')).toThrow(
      'bridge: WASM shim returned an unexpected payload shape',
    );
  });

  it('throws the payload-shape error when the shim returns a JSON array with elements', async () => {
    callParse.mockReturnValueOnce('[1,2,3]');
    const { parseSync } = await import('../src/index.js');
    expect(() => parseSync('echo hi')).toThrow(
      'bridge: WASM shim returned an unexpected payload shape',
    );
  });

  it('throws the payload-shape error when the shim returns a non-object JSON value', async () => {
    callParse.mockReturnValueOnce('"just a string"');
    const { parseSync } = await import('../src/index.js');
    expect(() => parseSync('echo hi')).toThrow(
      'bridge: WASM shim returned an unexpected payload shape',
    );
  });

  it('throws the payload-shape error when the shim returns null', async () => {
    callParse.mockReturnValueOnce('null');
    const { parseSync } = await import('../src/index.js');
    expect(() => parseSync('echo hi')).toThrow(
      'bridge: WASM shim returned an unexpected payload shape',
    );
  });
});
