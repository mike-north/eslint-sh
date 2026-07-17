/**
 * `readPackageVersion` is what makes criterion 5 (plugin.meta.version ===
 * package.json version) hold for every future release, not just today's —
 * see the `no-hardcoded-versions` engineering convention: a literal like
 * `"2.0.1"` silently drifts from the real published version on every
 * subsequent release.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { readPackageVersion } from '../src/version.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});

describe('readPackageVersion', () => {
  it("reads the real string version from this package's own package.json", () => {
    const version = readPackageVersion();
    expect(typeof version).toBe('string');
    expect(version.length).toBeGreaterThan(0);
  });

  it('negative: throws a descriptive error when package.json has no string "version" field', () => {
    vi.mocked(readFileSync).mockReturnValueOnce(
      JSON.stringify({ name: '@eslint-sh/eslint-plugin' }),
    );
    expect(() => readPackageVersion()).toThrow(/missing a string "version" field/);
  });

  it('negative: throws when package.json is not a JSON object (e.g. an array)', () => {
    vi.mocked(readFileSync).mockReturnValueOnce(JSON.stringify(['not', 'an', 'object']));
    expect(() => readPackageVersion()).toThrow(/missing a string "version" field/);
  });
});
