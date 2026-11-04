/**
 * Shared pieces of the per-rule regression tests for
 * https://github.com/mike-north/eslint-sh/issues/221 (criterion 3): the issue's
 * reproduction pattern and subject, and a helper that captures a result or a thrown error.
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
 * What {@link attempt} observed: the result or the thrown error.
 *
 * @internal
 */
export type Attempt<T> =
  { readonly ok: true; readonly result: T } | { readonly ok: false; readonly error: unknown };

/**
 * Runs `run` and returns its result, or the error it threw. The tests assert on
 * the outcome, not on wall-clock time: without the guard the issue's input
 * takes about 30 s to lint and the expected configuration error never arrives,
 * so a missing guard fails the test without a timing threshold that a loaded
 * CI runner could trip.
 *
 * @internal
 */
export function attempt<T>(run: () => T): Attempt<T> {
  try {
    return { ok: true, result: run() };
  } catch (error) {
    return { ok: false, error };
  }
}
