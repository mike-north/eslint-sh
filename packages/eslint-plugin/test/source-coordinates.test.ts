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

/**
 * Regression coverage for the `Int32Array` byte table (issue #112). Byte
 * offsets follow the WHATWG Encoding `TextEncoder` output for the source, so
 * every expected value below is counted by hand from UTF-8 widths: U+0000–U+007F
 * take 1 byte, U+0080–U+07FF 2, other BMP code points 3, supplementary
 * characters (a surrogate pair) 4, and a lone surrogate the 3 bytes of U+FFFD.
 *
 * @see https://encoding.spec.whatwg.org/#utf-8-encoder
 * @see https://github.com/mike-north/eslint-sh/issues/112
 */
describe('byte table built from code-unit arithmetic (#112)', () => {
  it('treats CRLF as one line break at its LF', () => {
    // a=0 \r=1 \n=2 b=3 \r=4 \n=5, EOF=6
    const coordinates = new SourceCoordinates('a\r\nb\r\n');
    expect(coordinates.fromByteOffset(1)).toEqual({ index: 1, line: 1, column: 2 });
    expect(coordinates.fromByteOffset(2)).toEqual({ index: 2, line: 1, column: 3 });
    expect(coordinates.fromByteOffset(3)).toEqual({ index: 3, line: 2, column: 1 });
    expect(coordinates.fromByteOffset(6)).toEqual({ index: 6, line: 3, column: 1 });
  });

  it('maps a 4-byte emoji to its two UTF-16 code units', () => {
    // a=byte 0; U+1F389 = bytes 1..4 (units 1..2); b=byte 5 (unit 3); EOF=6 (unit 4)
    const coordinates = new SourceCoordinates('a🎉b');
    expect(coordinates.fromByteOffset(1)).toEqual({ index: 1, line: 1, column: 2 });
    expect(coordinates.fromByteOffset(5)).toEqual({ index: 3, line: 1, column: 4 });
    expect(coordinates.fromByteOffset(6)).toEqual({ index: 4, line: 1, column: 5 });
  });

  it.each([
    ['a high surrogate followed by a non-surrogate', 'a\ud800b'],
    ['a lone low surrogate', 'a\udc00b'],
  ])('counts %s as the three bytes of U+FFFD', (_label, source) => {
    // a=byte 0; the surrogate = bytes 1..3 (unit 1); b=byte 4 (unit 2); EOF=5
    const coordinates = new SourceCoordinates(source);
    expect(coordinates.fromByteOffset(1)).toEqual({ index: 1, line: 1, column: 2 });
    expect(coordinates.fromByteOffset(4)).toEqual({ index: 2, line: 1, column: 3 });
    expect(coordinates.fromByteOffset(5)).toEqual({ index: 3, line: 1, column: 4 });
    expect(() => coordinates.fromByteOffset(2)).toThrow('boundary');
    expect(() => coordinates.fromByteOffset(3)).toThrow('boundary');
  });

  it('does not pair a low surrogate that precedes a high surrogate', () => {
    // U+DC00 = bytes 0..2, U+D800 = bytes 3..5: two lone surrogates, not one 4-byte character.
    const coordinates = new SourceCoordinates('\udc00\ud800');
    expect(coordinates.fromByteOffset(3)).toEqual({ index: 1, line: 1, column: 2 });
    expect(coordinates.fromByteOffset(6)).toEqual({ index: 2, line: 1, column: 3 });
    expect(() => coordinates.fromByteOffset(4)).toThrow('boundary');
  });

  it('counts a high surrogate at the end of the source as a lone surrogate', () => {
    const coordinates = new SourceCoordinates('a\ud83c');
    expect(coordinates.fromByteOffset(4)).toEqual({ index: 2, line: 1, column: 3 });
    expect(() => coordinates.fromByteOffset(5)).toThrow('boundary');
  });

  it.each([
    // [label, source, interior byte offsets, offset of the following `y`, UTF-16 index of `y`]
    ['2-byte', 'xéy', [2], 3, 2],
    ['3-byte', 'x€y', [2, 3], 4, 2],
    ['4-byte', 'x🎉y', [2, 3, 4], 5, 3],
  ])('rejects every offset inside a %s sequence', (_label, source, interior, after, afterIndex) => {
    const coordinates = new SourceCoordinates(source);
    for (const offset of interior) {
      expect(() => coordinates.fromByteOffset(offset)).toThrow('boundary');
    }
    // The bytes on either side of the sequence are boundaries.
    expect(coordinates.fromByteOffset(1)).toEqual({ index: 1, line: 1, column: 2 });
    expect(coordinates.fromByteOffset(after)).toEqual({
      index: afterIndex,
      line: 1,
      column: afterIndex + 1,
    });
  });

  it('rejects offsets before the start and past the end, but accepts the end itself', () => {
    // é is 2 bytes, so 'aé' is 3 bytes long.
    const coordinates = new SourceCoordinates('aé');
    expect(coordinates.fromByteOffset(3)).toEqual({ index: 2, line: 1, column: 3 });
    expect(() => coordinates.fromByteOffset(-1)).toThrow('boundary');
    expect(() => coordinates.fromByteOffset(4)).toThrow('boundary');
    expect(() => coordinates.fromByteOffset(9)).toThrow('boundary');
  });
});
