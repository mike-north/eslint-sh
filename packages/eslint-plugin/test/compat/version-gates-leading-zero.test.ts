/**
 * The compat gate reads each part of `minBashVersion` as a number, so a
 * leading zero does not change the version: `"03"` is Bash 3.0, which is
 * older than the 4.0 minimum for associative arrays, and `"04"` is 4.0.
 * Expected values are written by hand from `docs/compat.md`.
 *
 * @see ../../docs/compat.md — "Versions compare numerically, major first, then minor"
 */
import { describe, expect, it } from 'vitest';
import { isFeatureAvailable } from '../../src/rules/compat/version-gates.js';

describe('isFeatureAvailable: version parts are numbers', () => {
  it.each([
    ['03', false],
    ['04', true],
    ['3.02', false],
  ])('bash %s against a 4.0 minimum is available: %s', (minBashVersion, expected) => {
    expect(isFeatureAvailable('associativeArrays', { dialect: 'bash', minBashVersion })).toBe(
      expected,
    );
  });
});
