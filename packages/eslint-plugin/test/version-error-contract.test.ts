/** Packaging corruption is an intentional runtime refusal, distinct from filesystem/JSON failures. */
import { expect, it, vi } from 'vitest';
vi.mock('node:fs', () => ({ readFileSync: () => '{"name":"broken-package"}' }));
import { readPackageVersion } from '../src/version.js';
it('identifies missing version metadata', () => {
  try {
    readPackageVersion();
    throw new TypeError('Expected missing metadata to fail');
  } catch (error) {
    expect(error).toHaveProperty('code', 'ESLINT_SH_PACKAGE_METADATA');
    expect(error).toBeInstanceOf(Error);
    if (error instanceof Error) expect(error.constructor).toBe(Error);
  }
});
