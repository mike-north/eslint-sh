/**
 * The Bash floor is a config contract, enforced before any rules run.
 * These consumer-facing checks use real ESLint rather than the validator
 * alone so that invalid combinations cannot be silently normalized away.
 */
import { describe, expect, it } from 'vitest';
import { verifyShell } from './helpers.js';

describe('languageOptions.minBashVersion', () => {
  it.each(['posix', 'mksh', 'zsh'])(
    'rejects a Bash floor for %s with an actionable config error',
    (dialect) => {
      expect(() =>
        verifyShell('echo ok\n', { languageOptions: { dialect, minBashVersion: '3.2' } }),
      ).toThrow(
        `languageOptions.minBashVersion: applies only to bash and bats; dialect is "${dialect}". Remove minBashVersion or set dialect to "bash" or "bats"`,
      );
    },
  );

  it.each([
    { shellVersion: '3.2' },
    { shellVersion: '3.2', minBashVersion: '3.2' },
    { shellVersion: undefined },
  ])(
    'rejects the removed shellVersion key even alongside its replacement: %j',
    (languageOptions) => {
      expect(() => verifyShell('echo ok\n', { languageOptions })).toThrow(
        'languageOptions.shellVersion: has been removed; use languageOptions.minBashVersion with dialect "bash" or "bats" instead',
      );
    },
  );

  it.each([undefined, 'bash', 'bats'])(
    'requires Bash 3.2 support with dialect %s, and preserves the portable advice',
    (dialect) => {
      const languageOptions = { ...(dialect ? { dialect } : {}), minBashVersion: '3.2' };
      expect(
        verifyShell('mapfile -t lines\n', {
          languageOptions,
          rules: { 'sh/compat/no-mapfile': 'error' },
        }).map(({ message }) => message),
      ).toEqual([
        '`mapfile` needs bash 4.0 or newer, but this file must support bash 3.2. Read the lines with a `while IFS= read -r` loop instead.',
      ]);
    },
  );

  it.each(['4', '4.0', '5.2', '99.99'])(
    'accepts a feature at or below floor %s without an upper version limit',
    (minBashVersion) => {
      expect(
        verifyShell('mapfile -t lines\n', {
          languageOptions: { minBashVersion },
          rules: { 'sh/compat/no-mapfile': 'error' },
        }),
      ).toEqual([]);
    },
  );
});
