import { describe, expect, it } from 'vitest';
import { corePlaceholder } from '../src/index.js';

describe('eslint-sh (umbrella re-export)', () => {
  it('re-exports corePlaceholder from @eslint-sh/core', () => {
    expect(corePlaceholder()).toBe('@eslint-sh/core');
  });
});
