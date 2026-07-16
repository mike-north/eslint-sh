import { describe, expect, it } from 'vitest';
import { corePlaceholder } from '../src/index.js';

describe('corePlaceholder', () => {
  it('returns the package identifier', () => {
    expect(corePlaceholder()).toBe('@eslint-sh/core');
  });
});
