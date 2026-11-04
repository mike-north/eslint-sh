/**
 * Shared pieces of the per-rule regression tests for
 * https://github.com/mike-north/eslint-sh/issues/221 (criterion 3): the issue's
 * reproduction pattern and subject, and a timer.
 *
 * @internal
 */

/**
 * The issue's reproduction pattern: upper-snake names ending in `_KEY`, with a nested repetition.
 *
 * @internal
 */
export const NESTED_PATTERN = '^([A-Z]+_?)*_KEY$';

/**
 * The safe rewrite the rule docs give for {@link NESTED_PATTERN}.
 *
 * @internal
 */
export const SAFE_PATTERN = '^[A-Z0-9_]*_KEY$';

/**
 * The issue's reproduction subject: 32 capital letters and a trailing `x`.
 * Against {@link NESTED_PATTERN} it took about 9 s per rule before the guard.
 *
 * @internal
 */
export const LONG_NAME = `${'A'.repeat(32)}x`;

/**
 * The issue's bound: "well under a second".
 *
 * @internal
 */
export const TIME_LIMIT_MS = 1000;

/**
 * What {@link timed} observed: the elapsed time, and the result or the thrown error.
 *
 * @internal
 */
export type Timed<T> = { readonly ms: number } & (
  { readonly ok: true; readonly result: T } | { readonly ok: false; readonly error: unknown }
);

/**
 * Runs `run` and returns how long it took, with its result or the error it threw.
 *
 * @internal
 */
export function timed<T>(run: () => T): Timed<T> {
  const start = performance.now();
  try {
    const result = run();
    return { ms: performance.now() - start, ok: true, result };
  } catch (error) {
    return { ms: performance.now() - start, ok: false, error };
  }
}
