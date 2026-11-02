/** Source coordinates adapt upstream byte offsets to exact JavaScript slicing boundaries for ESLint. */
import { describe, expect, it } from 'vitest';
import { SourceCoordinates } from '../src/language/source-coordinates.js';

describe('source-bound UTF-16 projection', () => {
  it('maps known UTF-8 boundaries after emoji and CJK independently of parser coordinates', () => {
    const coordinates = new SourceCoordinates('echo "🎉" 你好\r\nnext');
    expect(coordinates.fromByteOffset(12)).toEqual({ index: 10, line: 1, column: 11 });
    expect(coordinates.fromByteOffset(18)).toEqual({ index: 12, line: 1, column: 13 });
    expect(coordinates.fromByteOffset(20)).toEqual({ index: 14, line: 2, column: 1 });
  });

  it('does not collapse combining characters or tabs into display columns', () => {
    const coordinates = new SourceCoordinates('\te\u0301 x');
    expect(coordinates.fromByteOffset(5)).toEqual({ index: 4, line: 1, column: 5 });
  });

  it.each([-1, 1.5, 99, Number.NaN, Infinity])(
    'rejects an offset outside this exact source: %s',
    (offset) => {
      expect(() => new SourceCoordinates('🎉').fromByteOffset(offset)).toThrow();
    },
  );

  it('rejects an interior UTF-8 byte instead of manufacturing a character boundary', () => {
    expect(() => new SourceCoordinates('🎉').fromByteOffset(1)).toThrow('boundary');
  });

  it('represents empty source and an EOF following a newline', () => {
    expect(new SourceCoordinates('').fromByteOffset(0)).toEqual({ index: 0, line: 1, column: 1 });
    expect(new SourceCoordinates('x\n').atIndex(2)).toEqual({ index: 2, line: 2, column: 1 });
  });
});
