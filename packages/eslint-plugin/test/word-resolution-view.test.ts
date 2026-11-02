/** Analysis of lint words must use their original syntax, not reinterpret the consumer projection. */
import { expect, it } from 'vitest';
import { resolveWord } from '../src/index.js';

it('rejects a fabricated lint word without associated upstream syntax', () => {
  expect(() =>
    resolveWord({
      type: 'Word',
      range: [0, 0],
      loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
    }),
  ).toThrow('parsed shell Word');
});
