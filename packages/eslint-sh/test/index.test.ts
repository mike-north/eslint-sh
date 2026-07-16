import { describe, expect, it } from 'vitest';
import { eslintShPlaceholder } from '../src/index.js';

describe('eslint-sh (umbrella placeholder)', () => {
  it('exports its own eslintShPlaceholder pending the @eslint-sh/eslint-plugin re-export', () => {
    expect(eslintShPlaceholder()).toBe('eslint-sh');
  });
});
