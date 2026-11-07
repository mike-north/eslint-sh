/**
 * `SourceCoordinates` at the edges of the UTF-8 width classes and of the
 * source itself. The byte table must follow the WHATWG Encoding `TextEncoder`
 * output exactly at every width boundary: U+007F is the last 1-byte code
 * point, U+0080 the first 2-byte one, U+07FF the last 2-byte one and U+0800
 * the first 3-byte one. A surrogate pair (high U+D800–U+DBFF, then low
 * U+DC00–U+DFFF) is one 4-byte supplementary character, from U+10000
 * (`𐀀`) through U+10FFFF (`􏿿`); any surrogate that is not
 * part of such a pair encodes as U+FFFD, three bytes.
 *
 * Every expected offset is counted by hand from those widths and written next
 * to the assertion. `atIndex` accepts exactly the integer UTF-16 indices
 * `0..source.length`, and `fromByteOffset` rejects any byte offset that is not
 * a character boundary of this exact source, including offsets past its end.
 *
 * @see https://encoding.spec.whatwg.org/#utf-8-encoder
 * @see https://infra.spec.whatwg.org/#surrogate
 * @see ../src/language/source-coordinates.ts — TSDoc of `SourceCoordinates`
 */
import { describe, expect, it } from 'vitest';
import { SourceCoordinates } from '../src/language/source-coordinates.js';

describe('UTF-8 width boundaries', () => {
  it('counts U+007F as one byte and U+0080 as two', () => {
    // U+007F = byte 0; "x" = byte 1 (unit 1).
    expect(new SourceCoordinates('\u007fx').fromByteOffset(1)).toEqual({
      index: 1,
      line: 1,
      column: 2,
    });
    // U+0080 = bytes 0..1; "x" = byte 2 (unit 1); byte 1 is interior.
    const coordinates = new SourceCoordinates('\u0080x');
    expect(coordinates.fromByteOffset(2)).toEqual({ index: 1, line: 1, column: 2 });
    expect(() => coordinates.fromByteOffset(1)).toThrow('is not a boundary');
  });

  it('counts U+07FF as two bytes and U+0800 as three', () => {
    // U+07FF = bytes 0..1; "x" = byte 2 (unit 1).
    expect(new SourceCoordinates('߿x').fromByteOffset(2)).toEqual({
      index: 1,
      line: 1,
      column: 2,
    });
    // U+0800 = bytes 0..2; "x" = byte 3 (unit 1); byte 2 is interior.
    const coordinates = new SourceCoordinates('ࠀx');
    expect(coordinates.fromByteOffset(3)).toEqual({ index: 1, line: 1, column: 2 });
    expect(() => coordinates.fromByteOffset(2)).toThrow('is not a boundary');
  });

  it.each([
    ['U+10000, the first supplementary character', '𐀀x'],
    ['U+10FFFF, the last supplementary character', '􏿿x'],
  ])('reads %s as one 4-byte character spanning two units', (_label, source) => {
    // The pair = bytes 0..3 (units 0..1); "x" = byte 4 (unit 2); EOF = byte 5 (unit 3).
    const coordinates = new SourceCoordinates(source);
    expect(coordinates.fromByteOffset(4)).toEqual({ index: 2, line: 1, column: 3 });
    expect(coordinates.fromByteOffset(5)).toEqual({ index: 3, line: 1, column: 4 });
    expect(() => coordinates.fromByteOffset(3)).toThrow('is not a boundary');
  });
});

describe('surrogates that do not form a pair encode as U+FFFD (three bytes each)', () => {
  it.each([
    ['a BMP character followed by a lone low surrogate', '你\udc00x'],
    ['two lone low surrogates', '\udc00\udc00x'],
    ['a high surrogate followed by a private-use character above U+DFFF', '\ud800x'],
  ])('%s: two 3-byte units, then "x"', (_label, source) => {
    // Unit 0 = bytes 0..2; unit 1 = bytes 3..5; "x" = byte 6 (unit 2); EOF = byte 7 (unit 3).
    const coordinates = new SourceCoordinates(source);
    expect(coordinates.fromByteOffset(3)).toEqual({ index: 1, line: 1, column: 2 });
    expect(coordinates.fromByteOffset(6)).toEqual({ index: 2, line: 1, column: 3 });
    expect(coordinates.fromByteOffset(7)).toEqual({ index: 3, line: 1, column: 4 });
  });
});

describe('offsets and indices outside this source', () => {
  it.each([3, 4, 5, 6])(
    'rejects byte offset %s past the end of a 2-byte source as not a boundary',
    (offset) => {
      expect(() => new SourceCoordinates('ab').fromByteOffset(offset)).toThrow(
        `byte offset ${String(offset)} is not a boundary in this source`,
      );
    },
  );

  it('accepts every UTF-16 index from 0 through the source length', () => {
    const coordinates = new SourceCoordinates('ab');
    expect(coordinates.atIndex(0)).toEqual({ index: 0, line: 1, column: 1 });
    expect(coordinates.atIndex(2)).toEqual({ index: 2, line: 1, column: 3 });
  });

  it.each([-1, 1.5, Number.NaN, 3])('rejects UTF-16 index %s with a RangeError', (index) => {
    expect(() => new SourceCoordinates('ab').atIndex(index)).toThrow(
      expect.objectContaining({
        code: 'ESLINT_SH_SOURCE_RANGE',
        message: `UTF-16 index ${String(index)} is outside this source`,
      }),
    );
  });
});
